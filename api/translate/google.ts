import type { VercelRequest, VercelResponse } from '@vercel/node';
import { translate } from 'google-translate-api-x';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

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
}

export const config = {
  maxDuration: 30,
};
