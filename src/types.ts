export interface ChapterLink {
  title: string;
  url: string;
}

export interface Chapter {
  title: string;
  translatedTitle?: string;
  url: string;
  originalContent: string;
  translatedContent: string;
  status: 'pending' | 'scraping' | 'translating' | 'completed' | 'error';
  selected?: boolean;
  retryCount?: number;
}
