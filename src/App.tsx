/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import { 
  BookOpen, 
  Download, 
  Loader2, 
  Play, 
  Settings, 
  ChevronRight, 
  CheckCircle2, 
  AlertCircle,
  FileText,
  Languages,
  Pause,
  Clock,
  Zap,
  Menu,
  X
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Chapter, ChapterLink } from './types';

export default function App() {
  const [url, setUrl] = useState('https://www.novel543.com/0618660005/dir');
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [isScraping, setIsScraping] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [isPaused, setIsPaused] = useState(false);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  
  // EPUB Metadata
  const [authorName, setAuthorName] = useState('Translated by AI');
  const [epubDescription, setEpubDescription] = useState('Translated using Google Translate and Literary Weaver.');
  const [novelTitle, setNovelTitle] = useState('Eternal First God');
  const [poster, setPoster] = useState('');
  
  const isPausedRef = useRef(false);

  useEffect(() => {
    // Only open sidebar by default on desktop
    if (window.innerWidth >= 1024) {
      setIsSidebarOpen(true);
    }
  }, []);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);



  const fetchChapterList = async () => {
    try {
      setIsScraping(true);
      setStatus('Fetching chapter list...');
      setError(null);
      
      const response = await fetch('/api/chapters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dirUrl: url })
      });
      
      const data = await response.json();
      if (data.error) throw new Error(data.error);

      if (data.poster) setPoster(data.poster);
      if (data.title) setNovelTitle(data.title);

      const initialChapters = data.chapters.map((link: ChapterLink) => ({
        title: link.title,
        url: link.url,
        originalContent: '',
        translatedContent: '',
        status: 'pending',
        selected: true,
        retryCount: 0
      }));

      setChapters(initialChapters);
      setNovelTitle(initialChapters.length > 0 ? "Eternal First God" : "Unnamed Project");
      setProgress({ current: 0, total: initialChapters.length });
      setStatus(`Found ${initialChapters.length} chapters.`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsScraping(false);
    }
  };

  const processNovel = async () => {
    if (chapters.length === 0) return;
    
    setIsScraping(true);
    setIsTranslating(true);
    setIsPaused(false);
    setError(null);

    const SCRAPE_CONCURRENCY = 2;
    const TRANSLATE_CONCURRENCY = 1;
    const MAX_RETRIES = 3;

    const updateChapter = (index: number, updates: Partial<Chapter>) => {
      setChapters(prev => {
        const next = [...prev];
        if (next[index]) {
            next[index] = { ...next[index], ...updates };
        }
        return next;
      });
    };

    const selectedIndices = chapters
      .map((c, i) => ({ ...c, index: i }))
      .filter(c => c.selected && c.status !== 'completed')
      .map(c => c.index);

    const scrapeQueue = [...selectedIndices];
    const translateQueue: { index: number; content: string }[] = [];
    
    // Track active scrapers
    let activeScrapers = SCRAPE_CONCURRENCY;

    const updateProgress = () => {
        setChapters(prev => {
            const done = prev.filter(c => c.selected && c.status === 'completed').length;
            const total = prev.filter(c => c.selected).length;
            setProgress({ current: done, total });
            return prev;
        });
    };

    const scraperWorker = async () => {
      while (true) {
        if (isPausedRef.current) {
          await new Promise(r => setTimeout(r, 500));
          continue;
        }

        const i = scrapeQueue.shift();
        if (i === undefined) {
            activeScrapers--;
            break;
        }

        let attempt = 0;
        let success = false;

        while (attempt < MAX_RETRIES && !success) {
          try {
            attempt++;
            updateChapter(i, { status: 'scraping', retryCount: attempt });
            
            // Mandatory delay between requests
            await new Promise(r => setTimeout(r, 3000 + Math.random() * 2000));

            const contentRes = await fetch('/api/content', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chapterUrl: chapters[i].url })
            });
            const contentData = await contentRes.json();
            if (contentData.error) throw new Error(contentData.error);
            
            const content = contentData.content || '';
            if (content.length < 50) {
                throw new Error('Extracted content too short (likely blocked or empty)');
            }

            updateChapter(i, { originalContent: content, status: 'translating', retryCount: 0 });
            translateQueue.push({ index: i, content });
            success = true;
          } catch (err: any) {
            console.error(`Scrape attempt ${attempt} failed for chapter ${i}:`, err);
            if (attempt >= MAX_RETRIES) {
              updateChapter(i, { status: 'error' });
            } else {
              await new Promise(r => setTimeout(r, 3000 * attempt));
            }
          }
        }
      }
    };

    const translatorWorker = async () => {
      while (true) {
        if (isPausedRef.current) {
          await new Promise(r => setTimeout(r, 500));
          continue;
        }

        const task = translateQueue.shift();
        if (!task) {
           if (activeScrapers <= 0 && translateQueue.length === 0) break;
           await new Promise(r => setTimeout(r, 1000));
           continue;
        }

        const { index: i, content: currentOriginalContent } = task;

        let attempt = 0;
        let success = false;

        while (attempt < MAX_RETRIES && !success) {
          try {
            attempt++;
            updateChapter(i, { status: 'translating', retryCount: attempt });

            let currentTitle = '';
            setChapters(prev => {
                currentTitle = prev[i].title || '';
                return prev;
            });

            if (!currentOriginalContent || currentOriginalContent.length < 50) {
                 throw new Error('Invalid content for translation');
            }

            // Delay between translations - more conservative
            await new Promise(r => setTimeout(r, 4000 + Math.random() * 2000));

            let translatedText = '';
            let translatedTitle = '';

            // Translate title
            const resTitle = await fetch('/api/translate/google', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: currentTitle })
            });
            const dataTitle = await resTitle.json();
            translatedTitle = dataTitle.translatedText || currentTitle;

            // Translate content - use 5000 chars limit (Google's safe limit)
            const translateRes = await fetch('/api/translate/google', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: currentOriginalContent.substring(0, 5000) })
            });
            const translateData = await translateRes.json();
            if (translateData.error) throw new Error(translateData.error);
            translatedText = translateData.translatedText || "";

            if (!translatedText || translatedText.length < 10) throw new Error('Translation failed result');

            updateChapter(i, { translatedContent: translatedText, translatedTitle, status: 'completed', retryCount: 0 });
            updateProgress();
            success = true;

          } catch (err: any) {
            console.error(`Translation attempt ${attempt} failed for chapter ${i}:`, err);
            if (attempt >= MAX_RETRIES) {
              updateChapter(i, { status: 'error' });
              updateProgress();
            } else {
              await new Promise(r => setTimeout(r, 4000 * attempt));
            }
          }
        }
      }
    };

    const scrapeWorkers = Array(SCRAPE_CONCURRENCY).fill(null).map(() => scraperWorker());
    const translateWorkers = Array(TRANSLATE_CONCURRENCY).fill(null).map(() => translatorWorker());

    setStatus(`Processing: ${SCRAPE_CONCURRENCY} scraping, ${TRANSLATE_CONCURRENCY} translation workers active...`);
    await Promise.all([...scrapeWorkers, ...translateWorkers]);

    setIsScraping(false);
    setIsTranslating(false);
    setStatus('Finished processing all selected chapters.');
  };

  const downloadEpub = async () => {
    try {
        setStatus('Generating EPUB...');
        const exportChapters = chapters.filter(c => c.selected && c.status === 'completed');
        
        if (exportChapters.length === 0) {
            alert('No selected and translated chapters to export!');
            return;
        }

        const response = await fetch('/api/generate-epub', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: novelTitle,
                author: authorName,
                description: epubDescription,
                chapters: exportChapters.map(c => ({
                    title: c.translatedTitle || c.title,
                    content: c.translatedContent
                }))
            })
        });

        if (!response.ok) throw new Error('EPUB generation failed');

        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${novelTitle.replace(/\s+/g, '_')}.epub`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setStatus('EPUB downloaded successfully!');
    } catch (err: any) {
        setError(err.message);
    }
  };

  const toggleChapter = (idx: number) => {
    const updated = [...chapters];
    updated[idx].selected = !updated[idx].selected;
    setChapters(updated);
  };

  const selectAll = (val: boolean) => {
    setChapters(chapters.map(c => ({ ...c, selected: val })));
  };

  const [rangeInput, setRangeInput] = useState('');

  const applyRange = () => {
    try {
      const parts = rangeInput.split(',').map(p => p.trim());
      const updated = [...chapters].map(c => ({ ...c, selected: false }));
      
      parts.forEach(part => {
        if (part.includes('-')) {
          const [start, end] = part.split('-').map(n => parseInt(n.trim()));
          if (!isNaN(start) && !isNaN(end)) {
            const min = Math.min(start, end);
            const max = Math.max(start, end);
            for (let i = min - 1; i < max; i++) {
              if (updated[i]) updated[i].selected = true;
            }
          }
        } else {
          const num = parseInt(part);
          if (!isNaN(num) && updated[num - 1]) {
            updated[num - 1].selected = true;
          }
        }
      });
      setChapters(updated);
      setStatus(`Selection applied: ${updated.filter(c => c.selected).length} chapters selected.`);
    } catch (err) {
      setError("Invalid range format. Use e.g., 1-10, 15, 20-25");
    }
  };

  const retryFailed = async () => {
    const updated = chapters.map(c => c.status === 'error' ? { ...c, status: 'pending' } as Chapter : c);
    setChapters(updated as Chapter[]);
    processNovel();
  };

  const projectsMeta = {
    titleCN: chapters.length > 0 ? "万古第一神" : "未命名项目",
    titleEN: chapters.length > 0 ? "Eternal First God" : "Unnamed Project",
    author: "风青阳",
    source: "timotxt.com"
  };

  const lastCompleted = chapters.findLast(c => c.status === 'completed');

  return (
    <div className="min-h-screen flex flex-col bg-editorial-bg text-editorial-accent">
      {/* Header */}
      <header className="h-16 lg:h-20 border-b border-thin flex items-center justify-between px-4 lg:px-10 shrink-0 bg-white sticky top-0 z-50">
        <div className="flex items-center gap-3 lg:gap-4">
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="lg:hidden p-2 hover:bg-gray-100 rounded-lg"
            aria-label="Toggle Menu"
          >
            {isSidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="w-8 h-8 lg:w-10 lg:h-10 bg-black flex items-center justify-center">
            <span className="text-white font-sans-alt font-bold text-base lg:text-lg">LW</span>
          </div>
          <span className="font-sans-alt font-bold text-[10px] uppercase tracking-widest-xs hidden xs:block">Literary Weaver</span>
        </div>
        <div className="flex gap-3 lg:gap-8 font-sans-alt text-[9px] lg:text-[10px] uppercase tracking-widest-xs font-semibold items-center">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${isTranslating && !isPaused ? 'bg-orange-600 animate-pulse' : 'bg-gray-300'}`}></span>
            <span className={isTranslating && !isPaused ? 'text-orange-600' : ''}>
              {isPaused ? 'Paused' : isTranslating ? 'Processing' : 'IDLE'}
            </span>
          </div>
          <span className="bg-gray-100 rounded px-2 py-1 text-[9px] lg:text-[10px]">Google Trans</span>
          <span className="hidden md:block">EPUB</span>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col lg:flex-row overflow-hidden relative">
        {/* Mobile Sidebar Overlay */}
        <AnimatePresence>
          {isSidebarOpen && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsSidebarOpen(false)}
              className="fixed inset-0 bg-black/40 z-30 lg:hidden"
            />
          )}
        </AnimatePresence>

        {/* Left Sidebar */}
        <aside className={`
          ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
          fixed lg:relative z-40 lg:z-0
          w-[85vw] sm:w-[350px] md:w-[400px] h-[calc(100vh-4rem)] lg:h-auto 
          border-r border-thin flex flex-col p-6 lg:p-10 justify-between bg-editorial-bg
          transition-transform duration-300 ease-in-out shadow-2xl lg:shadow-none
          overflow-y-auto
        `}>
          <div className="space-y-6 lg:space-y-8">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <div className="flex justify-between items-start mb-4">
                <p className="font-sans-alt text-[10px] uppercase tracking-widest-xs text-editorial-muted">Current Project</p>
                <button onClick={() => setIsSidebarOpen(false)} className="lg:hidden text-editorial-muted">
                    <X size={20} />
                </button>
              </div>
              <div className="flex gap-6 items-start mb-6">
                {poster && (
                    <motion.div 
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="w-24 h-32 bg-gray-200 shadow-lg shrink-0 overflow-hidden border border-thin"
                    >
                        <img src={poster} alt="Novel Cover" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    </motion.div>
                )}
                <div className="flex-1 space-y-4">
                    <div>
                        <label className="font-sans-alt text-[8px] uppercase tracking-widest-xs text-editorial-muted mb-1 block">Title</label>
                        <input 
                            type="text" 
                            value={novelTitle} 
                            onChange={(e) => setNovelTitle(e.target.value)}
                            className="w-full bg-transparent border-b border-thin font-serif text-2xl focus:outline-none focus:border-black italic"
                        />
                    </div>
                </div>
              </div>
              <div className="space-y-4">
                  <div>
                    <label className="font-sans-alt text-[8px] uppercase tracking-widest-xs text-editorial-muted mb-1 block">Author</label>
                    <input 
                        type="text" 
                        value={authorName} 
                        onChange={(e) => setAuthorName(e.target.value)}
                        className="w-full bg-transparent border-b border-thin font-sans-alt text-sm focus:outline-none focus:border-black"
                    />
                  </div>
                  <div>
                    <label className="font-sans-alt text-[8px] uppercase tracking-widest-xs text-editorial-muted mb-1 block">Description</label>
                    <textarea 
                        value={epubDescription} 
                        onChange={(e) => setEpubDescription(e.target.value)}
                        className="w-full bg-transparent border border-thin font-sans-alt text-[10px] p-2 h-20 resize-none focus:outline-none focus:border-black"
                    />
                  </div>
              </div>
              <p className="mt-6 text-sm text-editorial-muted leading-relaxed font-sans-alt">
                Source: {projectsMeta.source}<br />
                Source Author: {projectsMeta.author}
              </p>
            </motion.div>

            <div className="space-y-4 pt-10 border-t border-thin">
              <div className="flex justify-between items-end">
                <span className="font-sans-alt text-[10px] uppercase tracking-widest-xs text-editorial-muted">Chapters Found</span>
                <span className="text-2xl font-sans-alt">{chapters.length.toLocaleString()}</span>
              </div>
              <div className="flex justify-between items-end">
                <span className="font-sans-alt text-[10px] uppercase tracking-widest-xs text-editorial-muted">Completed</span>
                <span className="text-2xl font-sans-alt text-green-600">
                    {chapters.filter(c => c.status === 'completed').length.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between items-end">
                <span className="font-sans-alt text-[10px] uppercase tracking-widest-xs text-editorial-muted">Estimated size</span>
                <span className="text-2xl font-sans-alt">{(chapters.filter(c => c.status === 'completed').length * 0.05).toFixed(1)} MB</span>
              </div>
            </div>
          </div>

          <div className="bg-white p-6 border-thin shadow-sm">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-3 h-3 bg-black rounded-full"></div>
              <p className="font-sans-alt text-[10px] uppercase tracking-widest-xs font-bold">Workspace Active</p>
            </div>
            <p className="text-xs text-editorial-muted leading-relaxed font-sans-alt">
              Data is being processed in real-time. Export is required for permanent local storage.
            </p>
          </div>
        </aside>

        {/* Right Content Section */}
        <section className="flex-1 flex flex-col bg-[#F3F1ED] overflow-hidden">
          {/* URL Input Bar */}
          <div className="px-4 lg:px-10 py-6 lg:py-8 border-b border-thin flex flex-col bg-[#F3F1ED]">
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="flex-1 relative group">
                <input 
                  type="text" 
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="Enter novel directory URL..."
                  className="w-full bg-white border border-thin px-5 py-3 lg:py-3 font-sans-alt text-sm focus:outline-none focus:border-black transition-colors h-12 lg:h-auto"
                />
                <div className="absolute right-4 top-1/2 -translate-y-1/2 text-editorial-muted opacity-30 group-focus-within:opacity-100">
                  <Settings size={16} />
                </div>
              </div>
              <button 
                onClick={fetchChapterList}
                disabled={isScraping}
                className="bg-black text-white px-8 py-3 lg:py-3 font-sans-alt text-xs font-bold uppercase tracking-widest-xs hover:bg-gray-800 disabled:bg-gray-300 transition-all flex items-center justify-center gap-3 h-12 lg:h-auto shrink-0 shadow-sm"
              >
                {isScraping ? <Loader2 className="animate-spin" size={14} /> : <Zap size={14} />}
                Analyze
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-x-6 gap-y-2 mt-3">
              <button 
                onClick={() => setUrl('https://www.novel543.com/0618660005/dir')}
                className="text-[9px] lg:text-[10px] text-left uppercase font-sans-alt tracking-widest-xs text-editorial-muted hover:text-black transition-colors"
              >
                Shortcut 1: 我都大帝了...
              </button>
              <button 
                onClick={() => setUrl('https://www.timotxt.com/2006583679/dir')}
                className="text-[9px] lg:text-[10px] text-left uppercase font-sans-alt tracking-widest-xs text-editorial-muted hover:text-black transition-colors"
              >
                Shortcut 2: 万古第一神...
              </button>
            </div>
          </div>

          {/* Chapters Queue */}
          <div className="flex-1 p-6 lg:p-10 flex flex-col overflow-hidden">
            {chapters.length === 0 ? (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="h-full flex flex-col items-center justify-center text-center max-w-2xl mx-auto"
              >
                <div className="bg-white border-thin p-12 shadow-sm relative mb-12">
                   <div className="absolute -top-6 left-1/2 -translate-x-1/2 w-12 h-12 bg-black flex items-center justify-center text-white shadow-xl">
                      <BookOpen size={24} />
                   </div>
                   <h2 className="text-3xl font-serif mb-4 mt-4">Welcome to Literary Weaver</h2>
                   <p className="text-editorial-muted font-sans-alt text-sm leading-relaxed mb-8">
                     Enter a Chinese novel directory URL from sites like timotxt.com to begin the extraction and translation process. 
                     Our AI will handle the scraping and literary translation, delivering a professional EPUB for your collection.
                   </p>
                   <div className="flex flex-col gap-4 w-full">
                      <div className="relative group">
                          <input 
                            type="text" 
                            value={url}
                            onChange={(e) => setUrl(e.target.value)}
                            placeholder="https://www.timotxt.com/..."
                            className="w-full bg-editorial-bg border border-thin px-4 py-4 lg:px-5 font-sans-alt text-base focus:outline-none focus:border-black transition-colors"
                          />
                          <Settings className="absolute right-4 top-1/2 -translate-y-1/2 text-editorial-muted opacity-20" size={18} />
                      </div>
                      <div className="flex flex-col gap-3 px-1">
                        <button 
                          onClick={() => setUrl('https://www.novel543.com/0618660005/dir')}
                          className="text-[11px] lg:text-[10px] text-left uppercase font-sans-alt tracking-widest-xs text-editorial-muted hover:text-black transition-colors py-1"
                        >
                          Shortcut 1: 我都大帝了，系統竟然讓我收徒
                        </button>
                        <button 
                          onClick={() => setUrl('https://www.timotxt.com/2006583679/dir')}
                          className="text-[11px] lg:text-[10px] text-left uppercase font-sans-alt tracking-widest-xs text-editorial-muted hover:text-black transition-colors py-1"
                        >
                          Shortcut 2: 万古第一神 (Eternal First God)
                        </button>
                      </div>
                      <button 
                        onClick={fetchChapterList}
                        disabled={isScraping || !url}
                        className="bg-black text-white px-8 py-5 lg:py-4 font-sans-alt text-sm font-bold uppercase tracking-widest-xs hover:bg-gray-800 disabled:bg-gray-300 transition-all flex items-center justify-center gap-3"
                      >
                        {isScraping ? <Loader2 className="animate-spin" size={18} /> : <Zap size={18} />}
                        Analyze Novel Directory
                      </button>
                   </div>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-8 text-left opacity-60">
                   <div className="space-y-2">
                      <p className="font-sans-alt text-[10px] uppercase font-bold tracking-widest-xs">Extraction</p>
                      <p className="text-xs font-sans-alt">Automated site scraping with ad-removal technology.</p>
                   </div>
                   <div className="space-y-2">
                      <p className="font-sans-alt text-[10px] uppercase font-bold tracking-widest-xs">Translation</p>
                      <p className="text-xs font-sans-alt">Context-aware literary translation via Gemini AI.</p>
                   </div>
                   <div className="space-y-2 hidden lg:block">
                      <p className="font-sans-alt text-[10px] uppercase font-bold tracking-widest-xs">Export</p>
                      <p className="text-xs font-sans-alt">Standard EPUB 3.0 generation for any e-reader.</p>
                   </div>
                </div>
              </motion.div>
            ) : (
              <>
                <div className="flex flex-col gap-4 mb-6 lg:mb-8 border-b border-thin pb-6">
                  <div className="flex flex-col lg:flex-row justify-between lg:items-center gap-4">
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                      <h3 className="font-sans-alt text-[10px] uppercase tracking-widest-xs font-bold w-full sm:w-auto">Queue / Processing</h3>
                      <div className="flex gap-4">
                          <button onClick={() => selectAll(true)} className="text-[9px] uppercase font-bold text-editorial-muted hover:text-black transition-colors px-2 py-1 border border-thin lg:border-transparent">Select All</button>
                          <button onClick={() => selectAll(false)} className="text-[9px] uppercase font-bold text-editorial-muted hover:text-black transition-colors px-2 py-1 border border-thin lg:border-transparent">Clear All</button>
                          {chapters.some(c => c.status === 'error') && (
                              <button onClick={retryFailed} className="text-[9px] uppercase font-bold text-orange-600 hover:text-orange-700 px-2 py-1 border border-orange-200 lg:border-transparent">Retry Failed</button>
                          )}
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-2">
                        <input 
                            type="text" 
                            value={rangeInput}
                            onChange={(e) => setRangeInput(e.target.value)}
                            placeholder="Ex: 1-10, 15-20"
                            className="bg-white border border-thin px-3 py-1.5 text-[10px] font-sans-alt flex-1 sm:w-32 focus:outline-none focus:border-black"
                        />
                        <button 
                            onClick={applyRange}
                            className="text-[9px] uppercase font-bold bg-black text-white px-4 py-2 hover:bg-gray-800 transition-colors shrink-0"
                        >
                            Apply
                        </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="h-1 w-20 lg:w-32 bg-editorial-line rounded-full overflow-hidden">
                      <motion.div 
                        className="h-full bg-black"
                        animate={{ width: `${(progress.current / progress.total) * 100}%` }}
                      />
                    </div>
                    <span className="font-sans-alt text-[10px] font-bold">
                        {progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}%
                    </span>
                  </div>
                </div>

                <div className="space-y-1 flex-1 overflow-y-auto pr-4 scrollbar-thin">
                  {chapters.map((chapter, idx) => (
                      <div 
                        key={idx} 
                        className={`flex items-center gap-4 py-3 border-b border-white/50 transition-all ${
                          chapter.status === 'scraping' || chapter.status === 'translating' ? 'bg-white/40 px-4 -mx-4' : 'opacity-60'
                        }`}
                      >
                        <input 
                            type="checkbox" 
                            checked={chapter.selected} 
                            onChange={() => toggleChapter(idx)}
                            className="w-4 h-4 rounded border-thin text-black focus:ring-0"
                        />
                        <span className="font-sans-alt text-[10px] text-editorial-muted w-10">{(idx + 1).toString().padStart(4, '0')}</span>
                        <div className="flex-1 min-w-0">
                            <span className="text-sm block font-medium font-sans-alt truncate">{chapter.title}</span>
                            {chapter.translatedTitle && (
                                <span className="text-[10px] block text-editorial-muted italic font-serif truncate">{chapter.translatedTitle}</span>
                            )}
                        </div>
                        <div className="shrink-0 flex items-center gap-2">
                            {chapter.status === 'scraping' && (
                                <span className="text-[10px] font-sans-alt uppercase bg-white px-2 py-1 shadow-sm border border-thin italic flex items-center gap-1">
                                    <Loader2 className="animate-spin" size={10} /> Scraping
                                </span>
                            )}
                            {chapter.status === 'translating' && (
                                <span className="text-[10px] font-sans-alt uppercase bg-black text-white px-2 py-1 shadow-sm italic flex items-center gap-1">
                                    <Languages size={10} /> Translating
                                </span>
                            )}
                            {chapter.status === 'completed' && (
                                <span className="text-[10px] font-sans-alt uppercase text-green-600 bg-white/80 px-2 py-1">Ready</span>
                            )}
                            {chapter.status === 'error' && (
                                <button 
                                    onClick={() => toggleChapter(idx)} // For now just toggle, but maybe add retry specific?
                                    className="text-[10px] font-sans-alt uppercase text-red-600 bg-white/80 px-2 py-1 border border-red-200"
                                >
                                    Failed {chapter.retryCount && `(x${chapter.retryCount})`}
                                </button>
                            )}
                            {chapter.status === 'pending' && (
                                <span className="text-[10px] font-sans-alt uppercase text-editorial-muted bg-gray-200/50 px-2 py-1">Pending</span>
                            )}
                        </div>
                      </div>
                    ))
                  }
                </div>
              </>
            )}
          </div>

            {/* Live Preview Card */}
            {lastCompleted && (
                <motion.div 
                    initial={{ y: 20, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    className="mt-10 p-8 border-thin bg-white relative shadow-lg"
                >
                    <p className="font-sans-alt text-[10px] uppercase tracking-widest-xs text-editorial-muted mb-4 border-b border-thin pb-2">
                        Translation Preview: {lastCompleted.title}
                    </p>
                    <div className="max-h-32 overflow-hidden relative">
                        <p className="text-lg leading-relaxed italic font-serif text-editorial-accent/80">
                            "{lastCompleted.translatedContent.substring(0, 300)}..."
                        </p>
                        <div className="absolute bottom-0 inset-x-0 h-12 bg-gradient-to-t from-white to-transparent"></div>
                    </div>
                    <div className="absolute top-8 right-8 font-sans-alt text-[10px] text-editorial-muted italic">
                        Powered by Google Translate
                    </div>
                </motion.div>
            )}
        </section>
      </main>

      {/* Footer */}
      <footer className="shrink-0 lg:h-24 border-t border-thin px-6 lg:px-10 py-6 lg:py-0 flex flex-col lg:flex-row items-center justify-between gap-6 bg-white z-50">
        <div className="flex flex-wrap gap-6 lg:gap-12 text-editorial-muted w-full lg:w-auto justify-center lg:justify-start">
          <div className="space-y-1">
            <p className="font-sans-alt text-[9px] uppercase tracking-widest-xs">Process Status</p>
            <p className="font-sans-alt text-xs text-black font-bold uppercase truncate max-w-[200px]">
                {status || 'Awaiting Input'}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-sans-alt text-[9px] uppercase tracking-widest-xs">Translation Rate</p>
            <p className="font-sans-alt text-xs text-black font-bold">
                {isTranslating && !isPaused ? '0.8 Ch/min' : '0.0 Ch/min'}
            </p>
          </div>
          {error && (
            <div className="space-y-1 text-red-600">
                <p className="font-sans-alt text-[9px] uppercase tracking-widest-xs">System Error</p>
                <p className="font-sans-alt text-xs font-bold truncate max-w-[200px]">{error}</p>
            </div>
          )}
        </div>
        <div className="flex items-center gap-4 w-full lg:w-auto">
          {isTranslating && (
              <button 
                onClick={() => setIsPaused(!isPaused)}
                className="flex-1 lg:flex-none font-sans-alt text-[11px] uppercase tracking-widest-xs font-bold px-6 py-3 border border-black hover:bg-gray-50 transition-colors flex items-center justify-center gap-2"
              >
                {isPaused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
                {isPaused ? 'Resume' : 'Pause'}
              </button>
          )}
          {!isTranslating && chapters.length > 0 && (
              <button 
                onClick={processNovel}
                className="flex-1 lg:flex-none font-sans-alt text-[11px] uppercase tracking-widest-xs font-bold px-8 py-3 bg-black text-white hover:bg-gray-800 transition-colors"
                disabled={isScraping}
              >
                Start
              </button>
          )}
          <button 
            onClick={downloadEpub}
            disabled={chapters.filter(c => c.status === 'completed').length === 0}
            className="flex-1 lg:flex-none font-sans-alt text-[11px] uppercase tracking-widest-xs font-bold px-8 py-3 bg-black text-white hover:bg-gray-800 disabled:bg-gray-300 transition-all flex items-center justify-center gap-2"
          >
            <Download size={14} />
            EPUB
          </button>
        </div>
      </footer>
    </div>
  );
}
