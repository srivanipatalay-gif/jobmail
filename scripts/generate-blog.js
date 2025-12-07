const fs = require('fs');
const path = require('path');
const matter = require('gray-matter');
const MarkdownIt = require('markdown-it');

const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: true
});

const CONTENT_DIR = path.join(__dirname, '..', 'content', 'blog');
const OUTPUT_JSON = path.join(__dirname, '..', 'Frontend', 'data', 'blogs.json');
const OUTPUT_BLOG_DIR = path.join(__dirname, '..', 'Frontend', 'pages', 'blog');
const TEMPLATE_PATH = path.join(__dirname, '..', 'Frontend', 'pages', 'blog', '_template.html');

function generateBlogPages() {
    console.log('🚀 Starting blog generation...\n');

    // Read all markdown files
    const files = fs.readdirSync(CONTENT_DIR).filter(f => f.endsWith('.md'));

    if (files.length === 0) {
        console.log('⚠️ No markdown files found in content/blog/');
        return;
    }

    const posts = [];
    const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');

    files.forEach(file => {
        const filePath = path.join(CONTENT_DIR, file);
        const fileContent = fs.readFileSync(filePath, 'utf8');

        // Parse frontmatter
        const { data, content } = matter(fileContent);

        // Convert markdown to HTML
        const htmlContent = md.render(content);

        // Create post object
        const post = {
            title: data.title || 'Untitled',
            slug: data.slug || file.replace('.md', ''),
            description: data.description || '',
            date: data.date || new Date().toISOString().split('T')[0],
            category: data.category || 'General',
            featured: data.featured || false,
            author: data.author || 'JobMail AI Team',
            readTime: data.readTime || '5 min read',
            content: htmlContent
        };

        posts.push(post);

        // Generate individual blog post HTML file
        const postHtml = template
            .replace(/{{title}}/g, post.title)
            .replace(/{{description}}/g, post.description)
            .replace(/{{date}}/g, formatDate(post.date))
            .replace(/{{category}}/g, post.category)
            .replace(/{{author}}/g, post.author)
            .replace(/{{readTime}}/g, post.readTime)
            .replace(/{{content}}/g, post.content)
            .replace(/{{slug}}/g, post.slug);

        const outputPath = path.join(OUTPUT_BLOG_DIR, `${post.slug}.html`);
        fs.writeFileSync(outputPath, postHtml);
        console.log(`✅ Generated: /blog/${post.slug}.html`);
    });

    // Sort posts by date (newest first)
    posts.sort((a, b) => new Date(b.date) - new Date(a.date));

    // Create JSON without the full content (for listing page)
    const listingData = posts.map(({ content, ...rest }) => rest);

    // Write JSON file
    fs.writeFileSync(OUTPUT_JSON, JSON.stringify(listingData, null, 2));
    console.log(`\n📄 Generated: Frontend/data/blogs.json (${posts.length} posts)`);

    console.log('\n🎉 Blog generation complete!');
}

function formatDate(dateStr) {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
}

// Run
generateBlogPages();
