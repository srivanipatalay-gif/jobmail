const fs = require('fs');
const path = require('path');

const BASE_URL = 'https://jobmail.cogniqlabs.com';

// SEO configurations for each page
const pages = {
    'Frontend/pages/index.html': {
        title: 'JobMail AI - AI-Powered Job Application Chrome Extension',
        description: 'Transform your job search with JobMail AI. Automatically generate personalized cold emails from LinkedIn job posts. Apply faster, land interviews quicker with our free Chrome extension.',
        keywords: 'job search, cold email generator, LinkedIn extension, job application, AI email, recruiter email finder, career tools, Chrome extension',
        ogType: 'website',
        structuredData: {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            "name": "JobMail AI",
            "description": "AI-powered Chrome extension that helps job seekers generate personalized cold emails from LinkedIn job posts",
            "applicationCategory": "BusinessApplication",
            "operatingSystem": "Chrome",
            "offers": {
                "@type": "Offer",
                "price": "0",
                "priceCurrency": "USD"
            },
            "aggregateRating": {
                "@type": "AggregateRating",
                "ratingValue": "5",
                "ratingCount": "50"
            }
        }
    },
    'Frontend/pages/features.html': {
        title: 'Features - JobMail AI | AI Email Generation & LinkedIn Integration',
        description: 'Discover JobMail AI features: automatic recruiter email detection, AI-powered personalized emails, Gmail integration, resume-based customization, and privacy-first design.',
        keywords: 'JobMail AI features, email automation, LinkedIn job tools, AI cold emails, recruiter finder',
        ogType: 'website',
        structuredData: {
            "@context": "https://schema.org",
            "@type": "WebPage",
            "name": "JobMail AI Features",
            "description": "Explore the powerful features of JobMail AI Chrome extension"
        }
    },
    'Frontend/pages/how-it-works.html': {
        title: 'How It Works - JobMail AI | 3 Simple Steps to Better Job Applications',
        description: 'Learn how JobMail AI works in 3 simple steps: Install the Chrome extension, browse LinkedIn jobs, and generate personalized emails instantly. Start landing more interviews today.',
        keywords: 'how JobMail AI works, job application process, LinkedIn email generator, cold email tutorial',
        ogType: 'website',
        structuredData: {
            "@context": "https://schema.org",
            "@type": "HowTo",
            "name": "How to Use JobMail AI",
            "description": "A guide to using JobMail AI for your job search",
            "step": [
                { "@type": "HowToStep", "name": "Install Extension", "text": "Add JobMail AI to Chrome from the Web Store" },
                { "@type": "HowToStep", "name": "Browse LinkedIn", "text": "Search for jobs on LinkedIn" },
                { "@type": "HowToStep", "name": "Generate Emails", "text": "Click to generate personalized cold emails" }
            ]
        }
    },
    'Frontend/pages/subscription.html': {
        title: 'Pricing & Plans - JobMail AI | Free & Premium Options',
        description: 'Choose the perfect JobMail AI plan for your job search. Free tier available with premium features for power users. Affordable pricing with no hidden fees.',
        keywords: 'JobMail AI pricing, job search tools pricing, Chrome extension free, premium job tools',
        ogType: 'website',
        structuredData: {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "JobMail AI Subscription",
            "description": "Premium job application automation tool",
            "offers": {
                "@type": "AggregateOffer",
                "lowPrice": "0",
                "highPrice": "9.99",
                "priceCurrency": "USD"
            }
        }
    },
    'Frontend/pages/about-new.html': {
        title: 'About Us - JobMail AI | Our Mission to Transform Job Searching',
        description: 'Meet the team behind JobMail AI. We are building the future of job applications with AI-powered tools that save time and get results. Privacy-first, user-focused.',
        keywords: 'JobMail AI team, about JobMail, Cogniq Labs, job search innovation',
        ogType: 'website',
        structuredData: {
            "@context": "https://schema.org",
            "@type": "AboutPage",
            "name": "About JobMail AI",
            "description": "Learn about our mission and team"
        }
    },
    'Frontend/pages/blog.html': {
        title: 'Blog - JobMail AI | Job Search Tips & Career Advice',
        description: 'Expert job search tips, career advice, and updates from JobMail AI. Learn how to optimize your applications, write better emails, and land more interviews.',
        keywords: 'job search tips, career advice, cold email tips, LinkedIn job search, resume tips',
        ogType: 'website',
        structuredData: {
            "@context": "https://schema.org",
            "@type": "Blog",
            "name": "JobMail AI Blog",
            "description": "Job search tips and career advice",
            "publisher": {
                "@type": "Organization",
                "name": "Cogniq Labs"
            }
        }
    }
};

// Generate SEO head content
function generateSEOHead(pagePath, config) {
    const url = `${BASE_URL}${pagePath.replace('Frontend/pages', '').replace('.html', '').replace('/index', '')}`;

    return `
    <!-- SEO Meta Tags -->
    <meta name="description" content="${config.description}">
    <meta name="keywords" content="${config.keywords}">
    <meta name="author" content="Cogniq Labs">
    <link rel="canonical" href="${url}">
    
    <!-- Open Graph / Facebook -->
    <meta property="og:type" content="${config.ogType}">
    <meta property="og:url" content="${url}">
    <meta property="og:title" content="${config.title}">
    <meta property="og:description" content="${config.description}">
    <meta property="og:image" content="${BASE_URL}/Frontend/assets/og-image.png">
    <meta property="og:site_name" content="JobMail AI">
    
    <!-- Twitter -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:url" content="${url}">
    <meta name="twitter:title" content="${config.title}">
    <meta name="twitter:description" content="${config.description}">
    <meta name="twitter:image" content="${BASE_URL}/Frontend/assets/og-image.png">
    
    <!-- Structured Data -->
    <script type="application/ld+json">
${JSON.stringify(config.structuredData, null, 2)}
    </script>`;
}

// Process each file
Object.entries(pages).forEach(([filePath, config]) => {
    if (!fs.existsSync(filePath)) {
        console.log(`⚠️ Skipped (not found): ${filePath}`);
        return;
    }

    let content = fs.readFileSync(filePath, 'utf8');

    // Check if SEO tags already exist
    if (content.includes('<!-- SEO Meta Tags -->')) {
        console.log(`⏭️ Already has SEO: ${filePath}`);
        return;
    }

    // Update title
    content = content.replace(/<title>.*?<\/title>/, `<title>${config.title}</title>`);

    // Add SEO tags after the title
    const seoHead = generateSEOHead(filePath, config);
    content = content.replace(
        /<title>.*?<\/title>/,
        `<title>${config.title}</title>${seoHead}`
    );

    fs.writeFileSync(filePath, content);
    console.log(`✅ Updated: ${filePath}`);
});

console.log('\n🎉 SEO optimization complete!');
