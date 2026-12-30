/* ============================================
   PUBLICTIC BUSINESS - i18n Multilingual System
   Supports: Kinyarwanda (rw), English (en), French (fr)
   ============================================ */

window.I18n = (function() {
  const translations = {
    rw: {
      // Navigation
      'nav.home': 'Ahabanza',
      'nav.features': 'Ibikoresho',
      'nav.pricing': 'Igiciro',
      'nav.about': 'Iwacu',
      'nav.login': 'Kwinjira',
      'nav.register': 'Iyandikishe',
      'nav.logout': 'Gusohoka',
      'nav.dashboard': 'Ikibaho',
      'nav.admin': 'Admin',
      'nav.client': 'Client',
      'nav.help': 'Ubufasha',

      // Hero
      'hero.title': 'Shyira Ibicuruzwa Byawe Ku Isi Yose',
      'hero.subtitle': 'Gucuruza ku mbuga nkoranyambaga: tangira ukohereza ibicuruzwa byawe kuri Facebook, Instagram na TikTok.',
      'hero.cta': 'Fungura Konte (Iminsi 7 Yubusa)',
      'hero.how': 'Reba uko bikorwa',

      // How it works
      'how.title': 'Uko Bikorwa',
      'how.1.title': 'Iyandikishe',
      'how.1.desc': 'Fungura konte yawe mu minota. Uhabwa iminsi 7 yose yubusa.',
      'how.2.title': 'Ongeraho Ibicuruzwa',
      'how.2.desc': 'Ongeraho amafoto, amashusho, n\'ibisobanuro by\'ibicuruzwa byawe.',
      'how.3.title': 'Posta Ku Social Media',
      'how.3.desc': 'Kohereza ibicuruzwa byawe kuri Facebook, Instagram, TikTok ku buryo bworoshye.',

      // Features
      'features.title': 'Ibikoresho Tugutera Imbere',
      'features.ai': 'AI Caption Generator',
      'features.ai.desc': 'Shakisha amagambo meza y\'ibicuruzwa byawe mu Kinyarwanda n\'Icyongereza.',
      'features.media': 'Gupakira Amashusho',
      'features.media.desc': 'Gupakira amafoto n\'amashusho y\'ibicuruzwa byawe mu buryo bworoshye.',
      'features.banner': 'Banner Creator',
      'features.banner.desc': 'Kurema amafoto y\'amatangazo meza y\'ibicuruzwa byawe mu buryo bwa click imwe.',
      'features.autopost': 'Auto-Post',
      'features.autopost.desc': 'Kohereza otomatike kuri Facebook, Instagram, TikTok.',
      'features.momo': 'Mobile Money Payments',
      'features.momo.desc': 'Kwishura no kwakira ukoresheje Paypack (MTN MoMo na Airtel Money).',
      'features.dashboard': 'Dashboard',
      'features.dashboard.desc': 'Kugenzura ibicuruzwa byawe, amasezerano, n\'ubucuruzi bwose.',

      // Pricing
      'pricing.title': 'Igiciro',
      'pricing.half_day': 'Amasaha 12',
      'pricing.full_day': 'Umunsi wose',
      'pricing.weekly': 'Icyumweru',
      'pricing.monthly': 'Ukwezi',
      'pricing.currency': 'RWF',
      'pricing.period': '/',
      'pricing.tier.half_day': '50 RWF / Amasaha 12',
      'pricing.tier.full_day': '100 RWF / Umunsi',
      'pricing.tier.weekly': '500 RWF / Icyumweru',
      'pricing.tier.monthly': '1500 RWF / Ukwezi',
      'pricing.get_started': 'Tangira',

      // Footer
      'footer.about': 'Iwacu',
      'footer.contact': 'Tuvugishe',
      'footer.links': 'Amahuriro',
      'footer.rights': 'Uburenganzira bwose burabitswe.',

      // Auth
      'auth.login.title': 'Kwinjira Ku Konte',
      'auth.login.email': 'Email cyangwa Telefone',
      'auth.login.password': 'Ijambo ry\'Ibanga',
      'auth.login.submit': 'Kwinjira',
      'auth.login.no_account': 'Nturafungura konte?',
      'auth.login.register': 'Iyandikishe hano',
      'auth.register.title': 'Fungura Konte Yawe',
      'auth.register.name': 'Izina',
      'auth.register.email': 'Email',
      'auth.register.phone': 'Telefone',
      'auth.register.password': 'Ijambo ry\'Ibanga',
      'auth.register.confirm': 'Emeza Ijambo ry\'Ibanga',
      'auth.register.submit': 'Fungura Konte',
      'auth.register.has_account': 'Usanzwe ufite konte?',
      'auth.register.login': 'Kwinjira',

      // Dashboard
      'dash.overview': 'Ibiciro',
      'dash.posts': 'Iposti',
      'dash.media': 'Amashusho',
      'dash.create_post': 'Sangira Iposti',
      'dash.social': 'Social Media',
      'dash.wallet': 'Wallet',
      'dash.banners': 'Amabenera',
      'dash.products': 'Ibicuruzwa',
      'dash.settings': 'Amategeko',
      'dash.subscription': 'Subscription',
      'dash.balance': 'Igiciro cy\'Agakamani',

      // Client
      'client.products': 'Ibicuruzwa',
      'client.sellers': 'Abacuruzi',
      'client.help': 'Ubufasha',
      'client.search': 'Rondera...',
      'client.all': 'Byose',
      'client.chat': 'Inkuru',

      // Favorites
      'favorites.title': 'Byibutswe',
      'favorites.products': 'ibicuruzwa byibukijwe',
      'favorites.added': 'Byabikwa mu byibutswe',
      'favorites.removed': 'Byakuywe mu byibutswe',
      'favorites.empty': 'Nta byibutswe. Kanda ku murima ku gicuruzwa icyo aricyo cyose kugira ngo ubyibutse.',

      // Admin
      'admin.overview': 'Ibiciro',
      'admin.users': 'Abakoresha',
      'admin.settings': 'Amategeko',
      'admin.daily_rate': 'Igiciro cy\'Umunsi',
      'admin.footer': 'Footer',

      // Subscription
      'sub.none': 'Nta Subscription',
      'sub.active': 'Subscription Yemewe',
      'sub.expired': 'Subscription Yarangiye',
      'sub.buy': 'Gura Subscription',
      'sub.expires': 'Iraho mu',

      // JobLog
      'joblog.jobs': 'Imirimo',
      'joblog.findJob': 'Shakisha Akazi',
      'joblog.findEmployee': 'Shakisha Umuntu',
      'joblog.login': 'Kwinjira',
      'joblog.register': 'Iyandikishe',
      'joblog.dashboard': 'Ikibaho',
      'joblog.profile': 'Umwirondoro',
      'joblog.notifications': 'Ibimenyetso',
      'joblog.chat': 'Ikiganiro',
      'joblog.postJob': 'Shyira Akazi',
      'joblog.applications': 'Ibirego',
      'joblog.employees': 'Abakozi',
      'joblog.publishers': 'Abatangaza Akazi',
      'joblog.employers': 'Abakoresha',
      'joblog.logout': 'Gusohoka',
      'joblog.save': 'Bika',
      'joblog.confirm': 'Emeza',
      'joblog.decline': 'Hakana',
      'joblog.workType': 'Ubwoko bw\'akazi',
      'joblog.employee': 'Umukozi',
      'joblog.publisher': 'Uwatangaza Akazi',

      // Extended navigation and footer
      'nav.marketplace': 'Isoko',
      'nav.spotlight': 'Ibyamamare',
      'nav.videos': 'Amashusho',
      'nav.findEmployee': 'Shakisha Umuntu',
      'nav.signUp': 'Iyandikishe',
      'nav.logIn': 'Kwinjira',
      'footer.youtube': 'YouTube',
      'footer.joblog': 'JobLog',
      'footer.madeForRwanda': 'Yakorewe abacuruzi bo mu Rwanda',
      'dash.groupMain': 'Iby' + "'" + 'ibanze',
      'dash.groupCreate': 'Kurema',
      'dash.groupSellGrow': 'Kugurisha no Gukura',
      'dash.groupWalletCommunity': 'Wallet n’Abaturage',
      'dash.groupSupport': 'Ubufasha',
      'dash.postStudio': 'Studio y’Iposti',
      'dash.posterCreator': 'Kurema Amafoto',
      'dash.orders': 'Ibihindwanwa',
      'dash.analytics': 'Ibarura',
      'dash.referrals': 'Abatumirwa',
      'dash.friends': 'Inshuti',
      'dash.feed': 'Ikirere',
      'dash.findEmployee': 'Shakisha Umuntu',
      'dash.sellerDashboard': 'Ikibaho cy’Umucuruzi',
      'dash.clientHub': 'Ikibaho cy’Umukiriya',
      'dash.myOrders': 'Ibihindwanwa byanjye',
      'dash.adminPanel': 'Ikibaho cy’Admin',

      // Videos
      'videos.eyebrow': 'Amashusho',
      'videos.title': 'Reba, Wige, Ukure',
      'videos.subtitle': 'Amashusho y’ubucuruzi n’ubwungani aturuka kuri YouTube, hamwe n’icyubahiro cy’abayakoze.',
      'videos.searchPlaceholder': 'Shakisha amashusho (urugero: trading)...',
      'videos.search': 'Shakisha',
      'videos.quick.forex': 'Forex',
      'videos.quick.crypto': 'Crypto',
      'videos.quick.business': 'Ubucuruzi',
      'videos.quick.risk': 'Gucunga Ibiza',
      'videos.trending': 'Amashusho Acyenewe',
      'videos.trendingSubtitle': 'Amashusho mashya kandi afite abareba benshi ku bucuruzi, forex na crypto.',
      'videos.follow': 'Kurikira',
      'videos.share': 'Sangira',
      'videos.linkCopied': 'Isano ykopiwe',
      'videos.copyFailed': 'Ntushobora gukoporora isano',
      'videos.all': 'Amashusho Yose',
      'videos.openYoutube': 'Fungura kuri YouTube',
      'videos.loading': 'Birimo gupakira...',
      'videos.empty': 'Nta mashusho yabonetse kuri “{q}”. Gerageza andi magambo.',
      'videos.noTrending': 'Nta mashusho acyenewe yabonetse ubu.',
      'videos.error': 'YouTube ntiboneka',
      'videos.tryAgain': 'Ongera ugerageze',
      'videos.watch': 'Reba kandi',
      'videos.related': 'Amashusho afitanye isano',
      'videos.moreFrom': 'Ibindi biva kuri {channel}',
      'videos.searchResults': 'Ibisubizo by’ishakisha',
      'videos.forQuery': 'Amashusho ya “{q}”',
      'videos.unavailable': 'Iyi video ntiboneka',
      'videos.unavailableDesc': 'Ntushobora gupakira iyi video kuri YouTube. Ishema n’uburenganzira biri kwa nyirayo.',
      'videos.views': 'abarebye',
      'videos.likes': 'bakunze',
      'videos.noDescription': 'Nta bisobanuro byatanzwe n’uwakoze iyi video.',
      'videos.copyLink': 'Koporora isano',
      'videos.shareTitle': 'Publistic Business - Amashusho',
      'videos.shareText': 'Reba amashusho y’ubucuruzi kuri Publistic Business',

      // Flyer studio
      'flyer.mediaTitle': 'Amafoto yo mu bubiko',
      'flyer.mediaHint': 'Hitamo ifoto y’ibicuruzwa yashyizweho kugira ngo ukore flyer ya AI.',
      'flyer.choosePhoto': 'Hitamo ifoto',
      'flyer.uploadPhoto': 'Ohereza ifoto',
      'flyer.uploading': 'Birimo kohereza...',
      'flyer.aiFlyer': 'AI Flyer (kugeza ubu ubuntu)',
      'flyer.aiFlyerHint': 'Hindura caption n’umutwe ukoresheje ifoto watoranije.',
      'flyer.aiFlyerDone': 'AI Flyer yateguwe.',
      'flyer.aiFlyerFailed': 'AI Flyer ntiyakunze. Ongera ugerageze.',
      'flyer.noMedia': 'Nta mafoto mu bubiko. Ohereza ifoto cyangwa ubanze ushyireho ibicuruzwa.',

      // Common

      'common.save': 'Bika',
      'common.cancel': 'Hagarika',
      'common.delete': 'Siba',
      'common.activate': 'Shyira mu gukoreshwa',
      'common.deactivate': 'Hagarika',
      'common.edit': 'Hindura',
      'common.loading': 'Birimo...',
      'common.error': 'Habaye ikosa',
      'common.success': 'Byagenze neza',
      'common.confirm': 'Emeza',
      'common.back': 'Subira Inyuma',
      'common.next': 'Komeza',
      'common.submit': 'Ohereza',
      'common.search': 'Rondera',
      'common.filter': 'Shungura',
      'common.close': 'Funga',
      'common.welcome': 'Murakaza neza',
      'common.no_data': 'Nta makuru',
    },

    en: {
      // Navigation
      'nav.home': 'Home',
      'nav.features': 'Features',
      'nav.pricing': 'Pricing',
      'nav.about': 'About',
      'nav.login': 'Login',
      'nav.register': 'Sign Up',
      'nav.logout': 'Logout',
      'nav.dashboard': 'Dashboard',
      'nav.admin': 'Admin',
      'nav.client': 'Client',
      'nav.help': 'Help',

      // Hero
      'hero.title': 'Bring Your Business To The World',
      'hero.subtitle': 'Social media commerce platform for Rwandan merchants. Start posting, selling, and growing today.',
      'hero.cta': 'Create Account (7 Days Free)',
      'hero.how': 'See how it works',

      // How it works
      'how.title': 'How It Works',
      'how.1.title': 'Register',
      'how.1.desc': 'Create your account in minutes. Get 7 days of free full access.',
      'how.2.title': 'Add Products',
      'how.2.desc': 'Upload photos, videos, and descriptions of your products.',
      'how.3.title': 'Post to Social',
      'how.3.desc': 'Share your products on Facebook, Instagram, TikTok with one click.',

      // Features
      'features.title': 'Powerful Features',
      'features.ai': 'AI Caption Generator',
      'features.ai.desc': 'Generate compelling product captions in Kinyarwanda and English.',
      'features.media': 'Media Upload',
      'features.media.desc': 'Upload product photos and videos with ease.',
      'features.banner': 'Banner Creator',
      'features.banner.desc': 'Create stunning product posters with one click.',
      'features.autopost': 'Auto-Post',
      'features.autopost.desc': 'Automatically post to Facebook, Instagram, TikTok.',
      'features.momo': 'MoMo Payments',
      'features.momo.desc': 'Pay and receive payments via Paypack (MTN MoMo and Airtel Money).',
      'features.dashboard': 'Dashboard',
      'features.dashboard.desc': 'Track your products, earnings, and business analytics.',

      // Pricing
      'pricing.title': 'Pricing',
      'pricing.half_day': '12 Hours',
      'pricing.full_day': 'Full Day',
      'pricing.weekly': 'Weekly',
      'pricing.monthly': 'Monthly',
      'pricing.currency': 'RWF',
      'pricing.period': '/',
      'pricing.tier.half_day': '50 RWF / 12 Hours',
      'pricing.tier.full_day': '100 RWF / Day',
      'pricing.tier.weekly': '500 RWF / Week',
      'pricing.tier.monthly': '1500 RWF / Month',
      'pricing.get_started': 'Get Started',

      // Footer
      'footer.about': 'About',
      'footer.contact': 'Contact',
      'footer.links': 'Links',
      'footer.rights': 'All rights reserved.',

      // Auth
      'auth.login.title': 'Login to Your Account',
      'auth.login.email': 'Email or Phone',
      'auth.login.password': 'Password',
      'auth.login.submit': 'Login',
      'auth.login.no_account': "Don't have an account?",
      'auth.login.register': 'Register here',
      'auth.register.title': 'Create Your Account',
      'auth.register.name': 'Full Name',
      'auth.register.email': 'Email',
      'auth.register.phone': 'Phone',
      'auth.register.password': 'Password',
      'auth.register.confirm': 'Confirm Password',
      'auth.register.submit': 'Create Account',
      'auth.register.has_account': 'Already have an account?',
      'auth.register.login': 'Login',

      // Dashboard
      'dash.overview': 'Overview',
      'dash.posts': 'Posts',
      'dash.media': 'Media',
      'dash.create_post': 'Create Post',
      'dash.social': 'Social Media',
      'dash.wallet': 'Wallet',
      'dash.banners': 'Banners',
      'dash.products': 'Products',
      'dash.settings': 'Settings',
      'dash.subscription': 'Subscription',
      'dash.balance': 'Wallet Balance',

      // Client
      'client.products': 'Products',
      'client.sellers': 'Merchants',
      'client.help': 'Help',
      'client.search': 'Search...',
      'client.all': 'All',
      'client.chat': 'Chat',

      // Favorites
      'favorites.title': 'Favorites',
      'favorites.products': 'favorited products',
      'favorites.added': 'Added to favorites',
      'favorites.removed': 'Removed from favorites',
      'favorites.empty': 'No favorites yet. Tap the heart on any product to save it here.',

      // Admin
      'admin.overview': 'Overview',
      'admin.users': 'Users',
      'admin.settings': 'Settings',
      'admin.daily_rate': 'Daily Rate',
      'admin.footer': 'Footer',

      // Subscription
      'sub.none': 'No Subscription',
      'sub.active': 'Active Subscription',
      'sub.expired': 'Subscription Expired',
      'sub.buy': 'Buy Subscription',
      'sub.expires': 'Expires in',

      // JobLog
      'joblog.jobs': 'Jobs',
      'joblog.findJob': 'Find a Job',
      'joblog.findEmployee': 'Find an Employee',
      'joblog.login': 'Login',
      'joblog.register': 'Register',
      'joblog.dashboard': 'Dashboard',
      'joblog.profile': 'Profile',
      'joblog.notifications': 'Notifications',
      'joblog.chat': 'Chat',
      'joblog.postJob': 'Post a Job',
      'joblog.applications': 'Applications',
      'joblog.employees': 'Employees',
      'joblog.publishers': 'Publishers',
      'joblog.employers': 'Employers',
      'joblog.logout': 'Logout',
      'joblog.save': 'Save',
      'joblog.confirm': 'Confirm',
      'joblog.decline': 'Decline',
      'joblog.workType': 'Work type',
      'joblog.employee': 'Employee',
      'joblog.publisher': 'Publisher',

      // Extended navigation and footer
      'nav.marketplace': 'Marketplace',
      'nav.spotlight': 'Spotlight',
      'nav.videos': 'Videos',
      'nav.findEmployee': 'Find Employee',
      'nav.signUp': 'Sign Up',
      'nav.logIn': 'Login',
      'footer.youtube': 'YouTube',
      'footer.joblog': 'JobLog',
      'footer.madeForRwanda': 'Built for Rwandan merchants',
      'dash.groupMain': 'Main',
      'dash.groupCreate': 'Create',
      'dash.groupSellGrow': 'Sell & Grow',
      'dash.groupWalletCommunity': 'Wallet & Community',
      'dash.groupSupport': 'Support',
      'dash.postStudio': 'Post Studio',
      'dash.posterCreator': 'Poster Creator',
      'dash.orders': 'Orders',
      'dash.analytics': 'Analytics',
      'dash.referrals': 'Referrals',
      'dash.friends': 'Friends',
      'dash.feed': 'Feed',
      'dash.findEmployee': 'Find Employee',
      'dash.sellerDashboard': 'Seller Dashboard',
      'dash.clientHub': 'Client Hub',
      'dash.myOrders': 'My Orders',
      'dash.adminPanel': 'Admin Panel',

      // Videos
      'videos.eyebrow': 'Video',
      'videos.title': 'Watch, Learn, Grow',
      'videos.subtitle': 'Business and trading videos from YouTube, with full credit and rights kept by their creators.',
      'videos.searchPlaceholder': 'Search videos (for example: trading)...',
      'videos.search': 'Search',
      'videos.quick.forex': 'Forex',
      'videos.quick.crypto': 'Crypto',
      'videos.quick.business': 'Business',
      'videos.quick.risk': 'Risk Management',
      'videos.trending': 'Trending Videos',
      'videos.trendingSubtitle': 'Fresh and popular videos about business, forex, and crypto.',
      'videos.follow': 'Follow',
      'videos.share': 'Share',
      'videos.linkCopied': 'Link copied',
      'videos.copyFailed': 'Could not copy the link',
      'videos.all': 'All Videos',
      'videos.openYoutube': 'Open on YouTube',
      'videos.loading': 'Loading...',
      'videos.empty': 'No real videos were returned for “{q}”. Try another search.',
      'videos.noTrending': 'No trending videos are available right now.',
      'videos.error': 'YouTube unavailable',
      'videos.tryAgain': 'Try again',
      'videos.watch': 'Keep watching',
      'videos.related': 'Related videos',
      'videos.moreFrom': 'More from {channel}',
      'videos.searchResults': 'Search results',
      'videos.forQuery': 'Videos for “{q}”',
      'videos.unavailable': 'Video unavailable',
      'videos.unavailableDesc': 'We could not load this video from YouTube. Creator credit and rights stay with the original channel.',
      'videos.views': 'views',
      'videos.likes': 'likes',
      'videos.noDescription': 'No description provided by the creator.',
      'videos.copyLink': 'Copy link',
      'videos.shareTitle': 'Publistic Business - Videos',
      'videos.shareText': 'Watch business videos on Publistic Business',

      // Flyer studio
      'flyer.mediaTitle': 'Media Photos',
      'flyer.mediaHint': 'Choose an uploaded product photo to create an AI flyer.',
      'flyer.choosePhoto': 'Choose photo',
      'flyer.uploadPhoto': 'Upload photo',
      'flyer.uploading': 'Uploading...',
      'flyer.aiFlyer': 'AI Flyer (free tone)',
      'flyer.aiFlyerHint': 'Refresh the caption and headline using the photo you selected.',
      'flyer.aiFlyerDone': 'AI Flyer is ready.',
      'flyer.aiFlyerFailed': 'AI Flyer failed. Please try again.',
      'flyer.noMedia': 'No media photos yet. Upload one or add product media first.',

      // Common

      'common.save': 'Save',
      'common.cancel': 'Cancel',
      'common.delete': 'Delete',
      'common.activate': 'Activate',
      'common.deactivate': 'Deactivate',
      'common.edit': 'Edit',
      'common.loading': 'Loading...',
      'common.error': 'An error occurred',
      'common.success': 'Success',
      'common.confirm': 'Confirm',
      'common.back': 'Go Back',
      'common.next': 'Next',
      'common.submit': 'Submit',
      'common.search': 'Search',
      'common.filter': 'Filter',
      'common.close': 'Close',
      'common.welcome': 'Welcome',
      'common.no_data': 'No data',
    },

    fr: {
      'nav.home': 'Accueil',
      'nav.features': 'Fonctionnalites',
      'nav.pricing': 'Tarifs',
      'nav.about': 'A propos',
      'nav.login': 'Connexion',
      'nav.register': 'Inscription',
      'nav.logout': 'Deconnexion',
      'nav.dashboard': 'Tableau de bord',
      'nav.admin': 'Admin',
      'nav.client': 'Client',
      'nav.help': 'Aide',
      'hero.title': 'Votre Business Partout Dans Le Monde',
      'hero.subtitle': 'Plateforme de commerce social pour les marchands rwandais.',
      'hero.cta': 'Creer un Compte (7 Jours Gratuits)',
      'hero.how': 'Comment ca marche',
      'how.title': 'Comment Ca Marche',
      'how.1.title': 'Inscrivez-vous',
      'how.1.desc': 'Creez votre compte en quelques minutes. 7 jours d\'acces gratuit.',
      'how.2.title': 'Ajoutez des Produits',
      'how.2.desc': 'Telechargez photos et videos de vos produits.',
      'how.3.title': 'Publiez sur les Reseaux',
      'how.3.desc': 'Partagez vos produits sur Facebook, Instagram, TikTok.',
      'features.title': 'Fonctionnalites Puissantes',
      'features.ai': 'Generateur de Captions IA',
      'features.ai.desc': 'Generez des descriptions attrayantes pour vos produits.',
      'features.media': 'Telechargement de Medias',
      'features.media.desc': 'Telechargez facilement photos et videos.',
      'features.banner': 'Createur de Banners',
      'features.banner.desc': 'Creez des affiches epoustouflantes.',
      'features.autopost': 'Publication Auto',
      'features.autopost.desc': 'Publiez automatiquement sur les reseaux sociaux.',
      'features.momo': 'Paiements MoMo',
      'features.momo.desc': 'Payez et recevez via Paypack (MTN MoMo et Airtel Money).',
      'features.dashboard': 'Tableau de Bord',
      'features.dashboard.desc': 'Suivez vos produits, revenus et analyses.',
      'pricing.title': 'Tarifs',
      'pricing.half_day': '12 Heures',
      'pricing.full_day': 'Journee Complete',
      'pricing.weekly': 'Hebdomadaire',
      'pricing.monthly': 'Mensuel',
      'pricing.currency': 'RWF',
      'pricing.tier.half_day': '50 RWF / 12 Heures',
      'pricing.tier.full_day': '100 RWF / Jour',
      'pricing.tier.weekly': '500 RWF / Semaine',
      'pricing.tier.monthly': '1500 RWF / Mois',
      'pricing.get_started': 'Commencer',
      'auth.login.title': 'Connexion',
      'auth.login.email': 'Email ou Telephone',
      'auth.login.password': 'Mot de Passe',
      'auth.login.submit': 'Se Connecter',
      'auth.login.no_account': 'Pas encore de compte?',
      'auth.login.register': "S'inscrire ici",
      'auth.register.title': 'Creer un Compte',
      'auth.register.name': 'Nom Complet',
      'auth.register.email': 'Email',
      'auth.register.phone': 'Telephone',
      'auth.register.password': 'Mot de Passe',
      'auth.register.confirm': 'Confirmer le Mot de Passe',
      'auth.register.submit': 'Creer le Compte',
      'auth.register.has_account': 'Deja un compte?',
      'auth.register.login': 'Se Connecter',
      'dash.overview': 'Apercu',
      'dash.posts': 'Publications',
      'dash.media': 'Medias',
      'dash.create_post': 'Creer une Publication',
      'dash.social': 'Reseaux Sociaux',
      'dash.wallet': 'Portefeuille',
      'dash.banners': 'Affiches',
      'dash.products': 'Produits',
      'dash.settings': 'Parametres',
      'dash.subscription': 'Abonnement',
      'dash.balance': 'Solde',
      'client.products': 'Produits',
      'client.sellers': 'Commercants',
      'client.help': 'Aide',
      'client.search': 'Rechercher...',
      'client.all': 'Tous',
      'client.chat': 'Chat',

      // Favorites
      'favorites.title': 'Favoris',
      'favorites.products': 'produits favoris',
      'favorites.added': 'Ajoute aux favoris',
      'favorites.removed': 'Retire des favoris',
      'favorites.empty': 'Aucun favori pour le moment. Touchez le coeur sur un produit pour le sauvegarder ici.',
      'admin.overview': 'Apercu',
      'admin.users': 'Utilisateurs',
      'admin.settings': 'Parametres',
      'admin.daily_rate': 'Tarif Quotidien',
      'admin.footer': 'Pied de Page',
      'sub.none': "Pas d'abonnement",
      'sub.active': 'Abonnement Actif',
      'sub.expired': 'Abonnement Expire',
      'sub.buy': "Acheter un Abonnement",
      'sub.expires': 'Expire dans',
      'joblog.jobs': 'Emplois',
      'joblog.findJob': 'Trouver un emploi',
      'joblog.findEmployee': 'Trouver un employe',
      'joblog.login': 'Connexion',
      'joblog.register': "S'inscrire",
      'joblog.dashboard': 'Tableau de bord',
      'joblog.profile': 'Profil',
      'joblog.notifications': 'Notifications',
      'joblog.chat': 'Discussion',
      'joblog.postJob': 'Publier une offre',
      'joblog.applications': 'Candidatures',
      'joblog.employees': 'Employes',
      'joblog.publishers': 'Editeurs',
      'joblog.employers': 'Employeurs',
      'joblog.logout': 'Deconnexion',
      'joblog.save': 'Enregistrer',
      'joblog.confirm': 'Confirmer',
      'joblog.decline': 'Refuser',
      'joblog.workType': 'Type de travail',
      'joblog.employee': 'Employe',
      'joblog.publisher': 'Editeur',

      // Extended navigation and footer
      'nav.marketplace': 'Marche',
      'nav.spotlight': 'A la une',
      'nav.videos': 'Videos',
      'nav.findEmployee': 'Trouver un employe',
      'nav.signUp': "S'inscrire",
      'nav.logIn': 'Connexion',
      'footer.youtube': 'YouTube',
      'footer.joblog': 'JobLog',
      'footer.madeForRwanda': 'Pour les commerces rwandais',
      'dash.groupMain': 'Principal',
      'dash.groupCreate': 'Creer',
      'dash.groupSellGrow': 'Vendre et Grandir',
      'dash.groupWalletCommunity': 'Portefeuille et Communaute',
      'dash.groupSupport': 'Assistance',
      'dash.postStudio': 'Studio de Publication',
      'dash.posterCreator': 'Createur d’Affiches',
      'dash.orders': 'Commandes',
      'dash.analytics': 'Analyses',
      'dash.referrals': 'Parrainages',
      'dash.friends': 'Amis',
      'dash.feed': 'Fil',
      'dash.findEmployee': 'Trouver un employe',
      'dash.sellerDashboard': 'Tableau du Vendeur',
      'dash.clientHub': 'Espace Client',
      'dash.myOrders': 'Mes Commandes',
      'dash.adminPanel': 'Panneau Admin',

      // Videos
      'videos.eyebrow': 'Video',
      'videos.title': 'Regardez, Apprenez, Grandissez',
      'videos.subtitle': 'Videos d’affaires et de trading de YouTube, avec credit et droits conserves par leurs createurs.',
      'videos.searchPlaceholder': 'Rechercher des videos (exemple: trading)...',
      'videos.search': 'Rechercher',
      'videos.quick.forex': 'Forex',
      'videos.quick.crypto': 'Crypto',
      'videos.quick.business': 'Business',
      'videos.quick.risk': 'Gestion du risque',
      'videos.trending': 'Videos Populaires',
      'videos.trendingSubtitle': 'Videos fraiches et populaires sur le business, le forex et la crypto.',
      'videos.follow': 'Suivre',
      'videos.share': 'Partager',
      'videos.linkCopied': 'Lien copie',
      'videos.copyFailed': 'Impossible de copier le lien',
      'videos.all': 'Toutes les Videos',
      'videos.openYoutube': 'Ouvrir sur YouTube',
      'videos.loading': 'Chargement...',
      'videos.empty': 'Aucune video reelle trouvee pour “{q}”. Essayez une autre recherche.',
      'videos.noTrending': 'Aucune video populaire disponible pour le moment.',
      'videos.error': 'YouTube indisponible',
      'videos.tryAgain': 'Reessayer',
      'videos.watch': 'Continuer',
      'videos.related': 'Videos similaires',
      'videos.moreFrom': 'Plus de {channel}',
      'videos.searchResults': 'Resultats de recherche',
      'videos.forQuery': 'Videos pour “{q}”',
      'videos.unavailable': 'Video indisponible',
      'videos.unavailableDesc': 'Impossible de charger cette video depuis YouTube. Le credit et les droits restent avec le createur.',
      'videos.views': 'vues',
      'videos.likes': 'j’aime',
      'videos.noDescription': 'Aucune description fournie par le createur.',
      'videos.copyLink': 'Copier le lien',
      'videos.shareTitle': 'Publistic Business - Videos',
      'videos.shareText': 'Regardez des videos d’affaires sur Publistic Business',

      // Flyer studio
      'flyer.mediaTitle': 'Photos des medias',
      'flyer.mediaHint': 'Choisissez une photo de produit telechargee pour creer un flyer IA.',
      'flyer.choosePhoto': 'Choisir la photo',
      'flyer.uploadPhoto': 'Telecharger une photo',
      'flyer.uploading': 'Telechargement...',
      'flyer.aiFlyer': 'Flyer IA (ton gratuit)',
      'flyer.aiFlyerHint': 'Actualisez la legende et le titre avec la photo choisie.',
      'flyer.aiFlyerDone': 'Le flyer IA est pret.',
      'flyer.aiFlyerFailed': 'Le flyer IA a echoue. Reessayez.',
      'flyer.noMedia': 'Aucune photo de media. Telechargez-en une ou ajoutez d’abord des medias produits.',

      'common.save': 'Enregistrer',
      'common.cancel': 'Annuler',
      'common.delete': 'Supprimer',
      'common.activate': 'Activer',
      'common.deactivate': 'Desactiver',
      'common.edit': 'Modifier',
      'common.loading': 'Chargement...',
      'common.error': 'Une erreur est survenue',
      'common.success': 'Succes',
      'common.confirm': 'Confirmer',
      'common.back': 'Retour',
      'common.next': 'Suivant',
      'common.submit': 'Soumettre',
      'common.search': 'Rechercher',
      'common.filter': 'Filtrer',
      'common.close': 'Fermer',
      'common.welcome': 'Bienvenue',
      'common.no_data': 'Aucune donnee',
    }
  };

  let currentLang = localStorage.getItem('lang') || 'rw';

  function normalizeAutoText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().toLowerCase();
  }

  const AUTO_TEXT_MAP = (() => {
    const map = new Map();
    Object.keys(translations).forEach(lang => {
      Object.entries(translations[lang]).forEach(([key, value]) => {
        if (typeof value !== 'string' || !value.trim()) return;
        const normalized = normalizeAutoText(value);
        if (normalized && !map.has(normalized)) map.set(normalized, key);
      });
    });
    return map;
  })();

  function autoI18nKey(value) {
    return AUTO_TEXT_MAP.get(normalizeAutoText(value));
  }

  function autoMarkText(scope) {
    const root = scope || document;
    root.querySelectorAll('*').forEach(el => {
      if (el.closest('[data-i18n-skip]')) return;
      if (['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'].includes(el.tagName)) return;
      if (el.children.length) return;
      const textKey = autoI18nKey(el.textContent);
      if (textKey && !el.hasAttribute('data-i18n')) el.setAttribute('data-i18n', textKey);
      const placeholder = el.getAttribute && el.getAttribute('placeholder');
      const placeholderKey = placeholder ? autoI18nKey(placeholder) : null;
      if (placeholderKey && !el.hasAttribute('data-i18n-placeholder')) el.setAttribute('data-i18n-placeholder', placeholderKey);
      const title = el.getAttribute && el.getAttribute('title');
      const titleKey = title ? autoI18nKey(title) : null;
      if (titleKey && !el.hasAttribute('data-i18n-title')) el.setAttribute('data-i18n-title', titleKey);
    });
  }

  function t(key, fallback) {
    const dict = translations[currentLang] || translations.rw;
    return dict[key] || translations.rw[key] || fallback || key;
  }

  function tf(key, vars, fallback) {
    let value = t(key, fallback);
    if (vars) Object.keys(vars).forEach(name => {
      value = value.replace(new RegExp('\\{' + name + '\\}', 'g'), String(vars[name]));
    });
    return value;
  }

  let mutationObserver = null;
  function observerOptions() {
    return { childList: true, subtree: true, characterData: true };
  }

  function applyI18nToElement(el) {
    if (!el || !el.getAttribute || el.closest('[data-i18n-skip]')) return;
    const leaf = !el.children.length || ['INPUT', 'TEXTAREA'].includes(el.tagName);
    if (!leaf) return;
    const textKey = el.getAttribute('data-i18n');
    if (textKey) {
      const value = t(textKey);
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (el.placeholder !== value) el.placeholder = value;
      } else if (el.textContent !== value) el.textContent = value;
    }
    const placeholderKey = el.getAttribute('data-i18n-placeholder');
    if (placeholderKey) {
      const value = t(placeholderKey);
      if (el.placeholder !== value) el.placeholder = value;
    }
    const titleKey = el.getAttribute('data-i18n-title');
    if (titleKey) {
      const value = t(titleKey);
      if (el.title !== value) el.title = value;
    }
  }

  function translateScope(scope) {
    const root = scope || document;
    if (mutationObserver) mutationObserver.disconnect();
    autoMarkText(root);
    applyI18nToElement(root);
    if (root.querySelectorAll) root.querySelectorAll('*').forEach(applyI18nToElement);
    if (mutationObserver && document.body) mutationObserver.observe(document.body, observerOptions());
  }

  function startDynamicI18n() {
    if (mutationObserver || typeof MutationObserver === 'undefined' || !document.body) return;
    let timer;
    mutationObserver = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => translateScope(document), 80);
    });
    mutationObserver.observe(document.body, observerOptions());
  }

  function setLang(lang) {
    if (translations[lang]) {
      currentLang = lang;
      localStorage.setItem('lang', lang);
      document.documentElement.lang = lang === 'rw' ? 'rw-RW' : lang;
      translateScope(document);
      document.dispatchEvent(new CustomEvent('pb:languagechange', { detail: { lang: currentLang } }));
    }
  }

  function getLang() { return currentLang; }

  function initLangSwitcher(container) {
    if (!container) return;
    const langs = [
      { code: 'rw', label: 'RW' },
      { code: 'en', label: 'EN' },
      { code: 'fr', label: 'FR' }
    ];
    container.innerHTML = '<div class="lang-switcher" role="group" aria-label="Language">' +
      langs.map(l =>
        `<button type="button" class="lang-btn ${l.code === currentLang ? 'active' : ''}" aria-pressed="${l.code === currentLang}" aria-label="Switch language to ${l.label}" title="${l.label}" onclick="I18n.setLang('${l.code}'); I18n.initLangSwitcher(this.parentElement.parentElement)">${l.label}</button>`
      ).join('') + '</div>';
  }

  function applyStoredLang() {
    try { startDynamicI18n(); setLang(currentLang); } catch {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyStoredLang);
  else applyStoredLang();
  window.addEventListener('pb:languagechange', function(){ try{ startDynamicI18n(); }catch(e){} });
  return { t, tf, setLang, getLang, initLangSwitcher, applyStoredLang, autoMarkText, translateScope };
})();
