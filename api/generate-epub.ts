import type { VercelRequest, VercelResponse } from '@vercel/node';
import epubGen from 'epub-gen-memory';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { title, author, description, chapters } = req.body;
  
  if (!title || !chapters || !Array.isArray(chapters) || chapters.length === 0) {
    return res.status(400).json({ error: 'Title and chapters are required' });
  }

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
    res.setHeader('Content-Disposition', `attachment; filename="${title.replace(/[^a-zA-Z0-9]/g, '_')}.epub"`);
    res.send(epubBuffer);
  } catch (error: any) {
    console.error('EPUB generation error:', error);
    res.status(500).json({ error: error.message });
  }
}

export const config = {
  maxDuration: 60,
};
