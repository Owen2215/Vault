import { createContext, useContext, useState, type ReactNode } from "react";

export type SearchMode = "keyword" | "semantic" | null;

interface SearchContextType {
  searchMode: SearchMode;
  setSearchMode: (mode: SearchMode) => void;
}

const SearchContext = createContext<SearchContextType | undefined>(undefined);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [searchMode, setSearchMode] = useState<SearchMode>(null);

  return (
    <SearchContext.Provider value={{ searchMode, setSearchMode }}>
      {children}
    </SearchContext.Provider>
  );
}

export function useSearchMode() {
  const context = useContext(SearchContext);
  if (!context) {
    throw new Error("useSearchMode must be used within SearchProvider");
  }
  return context;
}
