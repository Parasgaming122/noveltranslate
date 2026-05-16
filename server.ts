import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';
import * as cheerio from 'cheerio';
import epubGen from 'epub-gen-memory';
import fs from 'fs';
import dotenv from 'dotenv';
import { translate } from 'google-translate-api-x';

import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0'
];

function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

const app = express();

export default app;

async function startServer() {
  const port = 3000;

  app.use(express.json({ limit: '50mb' }));

  // API to fetch chapter list
  app.post('/api/chapters', async (req, res) => {
    const { dirUrl } = req.body;
    if (!dirUrl) {
      return res.status(400).json({ error: 'Directory URL is required' });
    }

    try {
      const baseUrl = new URL(dirUrl).origin;
      const response = await axios.get(dirUrl, {
        headers: {
          'User-Agent': getRandomUserAgent(),
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
          'Referer': baseUrl,
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache',
          'Upgrade-Insecure-Requests': '1',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-User': '?1',
          'Connection': 'keep-alive'
        },
        timeout: 20000
      });
      const $ = cheerio.load(response.data);
      
      const chapterLinks: { title: string; url: string }[] = [];
      
      // Selector for timotxt.com all chapters
      $('ul.all li a').each((_, el) => {
        const href = $(el).attr('href');
        if (href) {
          chapterLinks.push({
            title: $(el).text().trim(),
            url: new URL(href, baseUrl).href,
          });
        }
      });

      if (chapterLinks.length === 0) {
        // More specific list fallbacks for various sites
        $('div.index-container a, div.chapter-list a, div.list a, div.chapterlist a, div.index a, #chapterlist a').each((_, el) => {
          const text = $(el).text().trim();
          const href = $(el).attr('href');
          if (href && text.length > 0) {
            try {
              chapterLinks.push({
                title: text,
                url: new URL(href, baseUrl).href,
              });
            } catch(e) {}
          }
        });
      }

      if (chapterLinks.length === 0) {
        // Third fallback: any list items with a/href that contain "chapter" or Chinese "第" or common patterns
        $('li a, a').each((_, el) => {
          const text = $(el).text().trim();
          const href = $(el).attr('href');
          if (href && (text.includes('第') || /chapter|chap|ch\./i.test(text))) {
            try {
              chapterLinks.push({
                title: text,
                url: new URL(href, baseUrl).href,
              });
            } catch(e) {}
          }
        });
      }

      const uniqueChapters = Array.from(new Map(chapterLinks.map(c => [c.url, c])).values());

      // Attempt to find the novel title
      let bookTitle = '';
      const titleSelectors = [
        'meta[property="og:title"]', 'meta[property="og:book:name"]',
        'h1', '.book-title', '.title', '#title', '.info h1'
      ];
      for (const selector of titleSelectors) {
        if (selector.startsWith('meta')) {
          bookTitle = $(selector).attr('content') || '';
        } else {
          bookTitle = $(selector).text().trim();
        }
        if (bookTitle) break;
      }
      
      // Clean up common suffix like " List", " Index", "最新章节" etc
      if (bookTitle) {
        bookTitle = bookTitle.replace(/ 最新章节| 目录|章节列表|列表| Index| List|全文阅读|小说正文/g, '').trim();
      }

      // Attempt to find a poster/cover image
      let poster = '';
      const posterSelectors = [
        '.cover img', '#cover img', '.book-img img', '.pic img', 
        'div.book-img-box img', 'div.pic img', '.book-cover img',
        'meta[property="og:image"]', 'link[rel="image_src"]'
      ];

      for (const selector of posterSelectors) {
        if (selector.startsWith('meta')) {
          poster = $(selector).attr('content') || '';
        } else if (selector.startsWith('link')) {
          poster = $(selector).attr('href') || '';
        } else {
          poster = $(selector).attr('src') || '';
        }
        if (poster) break;
      }

      if (poster && !poster.startsWith('http')) {
        try {
          poster = new URL(poster, baseUrl).href;
        } catch (e) {}
      }

      res.json({ chapters: uniqueChapters, poster, title: bookTitle });
    } catch (error: any) {
      console.error('Fetch chapters error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // API to fetch chapter content
  app.post('/api/content', async (req, res) => {
    const { chapterUrl } = req.body;
    if (!chapterUrl) {
      return res.status(400).json({ error: 'Chapter URL is required' });
    }

    try {
      const baseUrl = new URL(chapterUrl).origin;
      const response = await axios.get(chapterUrl, {
        timeout: 20000,
        headers: {
          'User-Agent': getRandomUserAgent(),
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
          'Referer': baseUrl,
          'Upgrade-Insecure-Requests': '1',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-User': '?1',
          'Connection': 'keep-alive'
        }
      });
      const $ = cheerio.load(response.data);
      
      // Clean up ads and irrelevant elements
      $('.gadBlock, .adUnit, .adBlock, script, style, .clickforceads, .header, .footer, .nav, .menu, #comment, .sidebar').remove();
      
      // Main content selectors for common Chinese novel sites
      let content = $('div.chapter-content div.content').text().trim() || 
                    $('#content').text().trim() ||
                    $('#txt_content').text().trim() ||
                    $('#chapter-content').text().trim() ||
                    $('#chaptercontent').text().trim() ||
                    $('.read-content').text().trim() ||
                    $('.chapter-c').text().trim() ||
                    $('#book_text').text().trim() ||
                    $('.content-body').text().trim() ||
                    $('.post-content').text().trim() ||
                    $('div.content').text().trim() ||
                    $('.showtxt').text().trim() ||
                    $('#htmlContent').text().trim();

      if (!content || content.length < 200) {
        // Fallback: look for a cluster of <p> tags with significant text
        let bestContainer = '';
        let maxCharCount = 0;

        $('div, article, section').each((_, el) => {
          const $el = $(el);
          const id = $el.attr('id') || '';
          const className = $el.attr('class') || '';
          if (/nav|menu|sidebar|footer|header|comment|ad|pop|list|bottom|top/i.test(id + className)) return;

          // Clone to preserve original if I modify it
          const $clone = $el.clone();
          $clone.find('script, style, a, .ad, .advertisement').remove();
          
          const pTags = $clone.find('p');
          let totalText = '';
          
          if (pTags.length >= 3) {
             totalText = pTags.map((_, p) => $(p).text()).get().join('\n\n').trim();
          } else {
             // If no P tags, maybe it's just raw text with BR
             totalText = $clone.text().replace(/\s+/g, ' ').trim();
          }

          if (totalText.length > maxCharCount) {
            maxCharCount = totalText.length;
            bestContainer = totalText;
          }
        });

        if (bestContainer.length > 150) {
          content = bestContainer;
        } else {
          // Final fallback: any div with highest character count
          let maxLen = 0;
          let candidate = '';
          $('div').each((_, el) => {
            const $el = $(el);
            const className = $el.attr('class') || '';
            const id = $el.attr('id') || '';
            if (/nav|menu|sidebar|footer|header|comment|ad/i.test(className + id)) return;

            const text = $el.text().replace(/\s+/g, ' ').trim();
            if (text.length > maxLen) {
              maxLen = text.length;
              candidate = text;
            }
          });
          if (candidate.length > 100) content = candidate;
        }
      }

      if (!content || content.length < 50) {
         return res.status(404).json({ error: 'Content extraction failed. Page might be empty or protected.' });
      }

      // Post-processing: remove common "junk" lines often found in scraped novel text
      if (content) {
        content = content.split('\n')
          .map(line => line.trim())
          .filter(line => {
            if (line.length < 2) return false;
            // Filter out navigation/advertisement phrases
            return !(/上一章|下一章|目录|加入书签|推荐本书|返回书页|www\.|http|手机用户|最新章节|笔趣阁|小说网|请记住|网址|发布者/i.test(line));
          })
          .join('\n\n');
      }
      
      console.log(`Scraped content length: ${content?.length || 0} from ${chapterUrl}`);
      res.json({ content });
    } catch (error: any) {
      console.error('Fetch content error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // API to generate EPUB
  app.post('/api/generate-epub', async (req, res) => {
    const { title, author, description, chapters } = req.body;
    
    try {
      const options = {
        title,
        author,
        description,
      };
      const content = chapters.map((c: any) => ({
        title: c.title,
        content: c.content.split('\n').map((p: string) => `<p>${p.trim()}</p>`).join(''),
      }));

      // Handle potential ESM/CJS interop issues with epub-gen-memory
      const generator = (epubGen as any).default || epubGen;
      const epubBuffer = await generator(options, content);
      
      res.setHeader('Content-Type', 'application/epub+zip');
      res.setHeader('Content-Disposition', `attachment; filename="novel.epub"`);
      res.send(epubBuffer);
    } catch (error: any) {
      console.error('EPUB generation error:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // API to translate text using Google Translate (Free)
  app.post('/api/translate/google', async (req, res) => {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: 'Text is required' });

    const tlds = ['com', 'cn', 'co.kr', 'jp', 'de', 'es', 'it'];
    let lastError = null;

    for (const tld of tlds) {
      try {
        console.log(`Translating text (length: ${text.length}) using TLD: ${tld}`);
        const result: any = await translate(text, {
          to: 'en',
          tld: tld,
          rejectOnPartialFail: false,
          forceBatch: false
        });
        
        const translatedText = typeof result === 'string' ? result : (result.text || (Array.isArray(result) ? result[0].text : ''));
        
        if (translatedText) {
          return res.json({ translatedText });
        }
      } catch (error: any) {
        console.warn(`Translation failed for TLD ${tld}:`, error.message);
        lastError = error;
        // Wait a bit before trying next TLD
        await new Promise(r => setTimeout(r, 1000));
      }
    }

    console.error('All TLDs failed for Google Translate:', lastError);
    res.status(500).json({ error: lastError?.message || 'Translation service failed' });
  });

  // Serve static files / Vite middleware
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${port}`);
  });
}

if (import.meta.url.startsWith('file:') && process.argv[1] && (path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url)))) {
  startServer();
}
