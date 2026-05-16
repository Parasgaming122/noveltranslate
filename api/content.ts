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

        const $clone = $el.clone();
        $clone.find('script, style, a, .ad, .advertisement').remove();
        
        const pTags = $clone.find('p');
        let totalText = '';
        
        if (pTags.length >= 3) {
           totalText = pTags.map((_, p) => $(p).text()).get().join('\n\n').trim();
        } else {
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
}

export const config = {
  maxDuration: 30,
};
