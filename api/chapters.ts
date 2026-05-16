import type { VercelRequest, VercelResponse } from '@vercel/node';
import axios from 'axios';
import * as cheerio from 'cheerio';

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0'
];

function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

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
}

export const config = {
  maxDuration: 30,
};
