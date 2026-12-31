import type { Mention, MentionKey, SavedPage, Store } from "./types.ts";

export interface MemoryStore extends Store {
  pages: Map<string, SavedPage>;
  mentions: Map<string, Mention>;
}

/** 試すときのための置き場所。止めると消えます */
export const memoryStore = (): MemoryStore => {
  const pages = new Map<string, SavedPage>();
  const mentions = new Map<string, Mention>();
  const id = ({ source, target }: MentionKey) => JSON.stringify([source, target]);
  return {
    pages,
    mentions,
    savePage: (saved) => void pages.set(saved.page.url, saved),
    findPage: (url) => pages.get(url)?.page,
    saveMention: (mention) => void mentions.set(id(mention), mention),
    deleteMention: (key) => mentions.delete(id(key)),
  };
};
