const express = require("express");
const { authMiddleware } = require("../middleware/auth");

const router = express.Router();
const prisma = require('../prisma');
const { emitDashboardActivity } = require('../utils/realtime');
const { emitToUser, getSocketServer } = require('../socket/hub');

router.use(authMiddleware);

// Only published posts may be interacted with. Draft/scheduled/unpublished posts
// must never be visible or actionable by other users.
async function getPublicPost(postId) {
  return prisma.post.findFirst({ where: { id: postId, status: "posted" } });
}

function broadcastPostActivity(action, post, detail) {
  const payload = Object.assign({
    action,
    id: post.id,
    userId: post.userId,
    at: new Date().toISOString()
  }, detail || {});
  emitToUser(post.userId, 'post:changed', payload);
  const io = getSocketServer();
  if (io) io.emit('post:changed', payload);
}

router.post("/posts/:postId/like", async (req, res) => {
  const { postId } = req.params;
  const userId = req.userId;

  try {
    const post = await getPublicPost(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });

    const existing = await prisma.postLike.findUnique({
      where: { userId_postId: { userId, postId } },
    });

    if (existing) {
      await prisma.postLike.delete({
        where: { id: existing.id },
      });
      const count = await prisma.postLike.count({ where: { postId } });
      broadcastPostActivity('unliked', post, { likeCount: count });
      return res.json({ liked: false, count });
    }

    const like = await prisma.postLike.create({
      data: { userId, postId },
    });

    if (post.userId !== userId) {
      const liker = await prisma.user.findUnique({ where: { id: userId } });
      await prisma.notification.create({
        data: {
          userId: post.userId,
          type: "like",
          title: "Umuntu yakunda ipposti yawe",
          message: `${liker.name} yakunda ipposti yawe '${post.title}'`,
        },
      });
      emitDashboardActivity(post.userId, {
        id: `like-${like.id}`,
        type: 'like',
        category: 'engagement',
        title: `${liker.businessName || liker.name || 'Umukiriya'} yakunze post yawe`,
        message: post.title || '',
        at: like.createdAt,
        link: '/dashboard#feed',
        actor: { id: liker.id, name: liker.name, businessName: liker.businessName, avatar: liker.avatar },
        entity: { postId: post.id, likeId: like.id }
      });
    }

    const count = await prisma.postLike.count({ where: { postId } });
    broadcastPostActivity('liked', post, { likeCount: count });
    res.json({ liked: true, count });
  } catch (error) {
    res.status(500).json({ error: "Failed to toggle like" });
  }
});

router.get("/posts/:postId/likes", async (req, res) => {
  const { postId } = req.params;
  const userId = req.userId;

  try {
    const post = await getPublicPost(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });

    const count = await prisma.postLike.count({ where: { postId } });
    const liked = !!(await prisma.postLike.findUnique({
      where: { userId_postId: { userId, postId } },
    }));

    const likes = await prisma.postLike.findMany({
      where: { postId },
      include: { user: { select: { id: true, name: true, avatar: true, businessName: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const likers = likes.map((l) => ({
      id: l.user.id,
      name: l.user.businessName || l.user.name,
      avatar: l.user.avatar,
    }));

    res.json({ count, liked, likers });
  } catch (error) {
    res.status(500).json({ error: "Failed to get likes" });
  }
});

router.post("/posts/:postId/comment", async (req, res) => {
  const { postId } = req.params;
  const { text } = req.body;
  const userId = req.userId;

  try {
    const post = await getPublicPost(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });

    const comment = await prisma.postComment.create({
      data: { userId, postId, text },
      include: { user: { select: { id: true, name: true, avatar: true, businessName: true } } },
    });

    if (post.userId !== userId) {
      const commenter = comment.user;
      const preview = text.length > 50 ? text.substring(0, 50) + "..." : text;
      await prisma.notification.create({
        data: {
          userId: post.userId,
          type: "comment",
          title: "Ijambo rishya kuri ipposti",
          message: `${commenter.name}: ${preview}`,
          link: "/dashboard#posts",
        },
      });
      emitDashboardActivity(post.userId, {
        id: `comment-${comment.id}`,
        type: 'comment',
        category: 'engagement',
        title: `${commenter.businessName || commenter.name || 'Umukiriya'} yavuze kuri post yawe`,
        message: `"${post.title || ''}": ${text}`,
        at: comment.createdAt,
        link: '/dashboard#feed',
        actor: { id: commenter.id, name: commenter.name, businessName: commenter.businessName, avatar: commenter.avatar },
        entity: { postId: post.id, commentId: comment.id }
      });
    }

    const commentCount = await prisma.postComment.count({ where: { postId } });
    broadcastPostActivity('commented', post, { commentCount, commentId: comment.id });
    res.json(comment);
  } catch (error) {
    res.status(500).json({ error: "Failed to add comment" });
  }
});

router.get("/posts/:postId/comments", async (req, res) => {
  const { postId } = req.params;

  try {
    const post = await getPublicPost(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });

    const comments = await prisma.postComment.findMany({
      where: { postId },
      include: { user: { select: { id: true, name: true, avatar: true } } },
      orderBy: { createdAt: "asc" },
      take: 50,
    });

    res.json(comments);
  } catch (error) {
    res.status(500).json({ error: "Failed to get comments" });
  }
});

router.delete("/comments/:id", async (req, res) => {
  const { id } = req.params;
  const userId = req.userId;

  try {
    const comment = await prisma.postComment.findUnique({ where: { id } });

    if (!comment) {
      return res.status(404).json({ error: "Comment not found" });
    }

    if (comment.userId !== userId) {
      return res.status(403).json({ error: "Not authorized" });
    }

    await prisma.postComment.delete({ where: { id } });
    const post = await prisma.post.findUnique({ where: { id: comment.postId } });
    if (post) {
      const commentCount = await prisma.postComment.count({ where: { postId: comment.postId } });
      broadcastPostActivity('comment_deleted', post, { commentCount, commentId: comment.id });
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: "Failed to delete comment" });
  }
});

router.post("/posts/:postId/repost", async (req, res) => {
  const { postId } = req.params;
  const userId = req.userId;

  try {
    const post = await getPublicPost(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });

    const existing = await prisma.postRepost.findUnique({
      where: { userId_postId: { userId, postId } },
    });

    if (existing) {
      await prisma.postRepost.delete({ where: { id: existing.id } });
      const count = await prisma.postRepost.count({ where: { postId } });
      broadcastPostActivity('unreposted', post, { repostCount: count });
      return res.json({ reposted: false, count });
    }

    const repost = await prisma.postRepost.create({
      data: { userId, postId },
    });

    if (post.userId !== userId) {
      const repostUser = await prisma.user.findUnique({ where: { id: userId } });
      await prisma.notification.create({
        data: {
          userId: post.userId,
          type: "repost",
          title: "Ipposti yawe yasangijwe",
          message: `${repostUser.name} yasangize ipposti yawe '${post.title}'`,
        },
      });
      emitDashboardActivity(post.userId, {
        id: `repost-${repost.id}`,
        type: 'repost',
        category: 'engagement',
        title: `${repostUser.businessName || repostUser.name || 'Umukiriya'} yasangije post yawe`,
        message: post.title || '',
        at: repost.createdAt,
        link: '/dashboard#feed',
        actor: { id: repostUser.id, name: repostUser.name, businessName: repostUser.businessName, avatar: repostUser.avatar },
        entity: { postId: post.id, repostId: repost.id }
      });
    }

    const count = await prisma.postRepost.count({ where: { postId } });
    broadcastPostActivity('reposted', post, { repostCount: count });
    res.json({ reposted: true, count });
  } catch (error) {
    res.status(500).json({ error: "Failed to toggle repost" });
  }
});

router.get("/posts/:postId/reposts", async (req, res) => {
  const { postId } = req.params;
  const userId = req.userId;

  try {
    const post = await getPublicPost(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });

    const count = await prisma.postRepost.count({ where: { postId } });
    const reposted = !!(await prisma.postRepost.findUnique({
      where: { userId_postId: { userId, postId } },
    }));

    const reps = await prisma.postRepost.findMany({
      where: { postId },
      include: { user: { select: { id: true, name: true, avatar: true, businessName: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const reposters = reps.map((r) => ({
      id: r.user.id,
      name: r.user.businessName || r.user.name,
      avatar: r.user.avatar,
    }));

    res.json({ count, reposted, reposters });
  } catch (error) {
    res.status(500).json({ error: "Failed to get reposts" });
  }
});

router.get("/feed", async (req, res) => {
  const userId = req.userId;

  try {
    const posts = await prisma.post.findMany({
      where: { status: "posted" },
      include: {
        user: {
          select: { id: true, name: true, avatar: true, businessName: true },
        },
        _count: { select: { likes: true, comments: true, reposts: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    });

    const postIds = posts.map((p) => p.id);

    const myLikes = await prisma.postLike.findMany({
      where: { userId, postId: { in: postIds } },
      select: { postId: true },
    });
    const myReposts = await prisma.postRepost.findMany({
      where: { userId, postId: { in: postIds } },
      select: { postId: true },
    });

    const likedSet = new Set(myLikes.map((l) => l.postId));
    const repostedSet = new Set(myReposts.map((r) => r.postId));

    const feed = posts.map((post) => ({
      ...post,
      likedByMe: likedSet.has(post.id),
      repostedByMe: repostedSet.has(post.id),
    }));

    res.json(feed);
  } catch (error) {
    res.status(500).json({ error: "Failed to get feed" });
  }
});

module.exports = router;
