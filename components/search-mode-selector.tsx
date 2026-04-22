"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Search, Zap } from "lucide-react";

interface SearchModeSelectorProps {
  onModeChange: (mode: "keyword" | "semantic" | null) => void;
}

export function SearchModeSelector({
  onModeChange,
}: SearchModeSelectorProps) {
  const [activeMode, setActiveMode] = useState<"keyword" | "semantic" | null>(null);

  const handleModeToggle = (mode: "keyword" | "semantic") => {
    const newMode = activeMode === mode ? null : mode;
    setActiveMode(newMode);
    onModeChange(newMode);
  };

  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        variant={activeMode === "keyword" ? "default" : "outline"}
        onClick={() => handleModeToggle("keyword")}
        className="gap-2"
        title="Fast exact word matching"
      >
        <Search className="h-4 w-4" />
        Keyword
      </Button>
      <Button
        size="sm"
        variant={activeMode === "semantic" ? "default" : "outline"}
        onClick={() => handleModeToggle("semantic")}
        className="gap-2"
        title="Meaning-based search"
      >
        <Zap className="h-4 w-4" />
        Semantic
      </Button>
    </div>
  );
}
