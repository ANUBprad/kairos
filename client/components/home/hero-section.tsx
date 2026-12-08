"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

interface HeroSectionProps {
  isAuthenticated?: boolean;
}

export function HeroSection({ isAuthenticated = false }: HeroSectionProps) {
  const [activeTab, setActiveTab] = useState<"chat" | "mindmap" | "flashcard">("chat");

  return (
    <section className="relative pt-32 pb-20 md:pt-40 md:pb-28 overflow-hidden">
      {/* Golden Valley Background */}
      <div
        className="absolute inset-0 bg-[url('/landing/golden-valley-sunset.png')] bg-cover bg-center top-0 left-0 w-full h-full opacity-95"
        aria-hidden="true"
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        {/* Top Badge */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-border bg-card/80 backdrop-blur-xs text-xs font-medium text-muted-foreground mb-8 shadow-xs animate-fadeIn">
          <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-foreground font-semibold">Kairos 2.0</span>
          <span>•</span>
          <span>Next-Gen Grounded NotebookLM</span>
        </div>

        {/* Main Headline - slightly reduced font size */
        <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-semibold tracking-tight text-foreground max-w-5xl mx-auto leading-[1.12]">
          Turn your documents and media into{" "}
          <span className="underline decoration-zinc-400 dark:decoration-zinc-600 underline-offset-8">
            grounded intelligence
          </span>
          .
        </h1>}

        {/* Subtitle */}
        <p className="mt-6 text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed font-normal">
          Upload PDFs, websites, and YouTube videos. Chat with verified factual citations,
          generate study flashcards, interactive mind maps, and personalize responses with long-term memory.
        </p>

        {/* Action Buttons */}
        <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link
            href="/dashboard"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl bg-foreground text-background text-sm font-semibold hover:opacity-90 transition-all shadow-md active:scale-[0.99]"
          >
            <span>{isAuthenticated ? "Open Your Workspace" : "Start Exploring Free"}</span>
            <ArrowRight className="w-4 h-4" />
          </Link>

          <a
            href="#studio"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl border border-border bg-card hover:bg-muted text-foreground text-sm font-medium transition-all shadow-xs"
          >
            Explore Studio Tools
          </a>
        </div>

        {/* Quick Format Badges */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-border bg-card/60">
            PDF &amp; Markdown
          </span>
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-border bg-card/60">
            YouTube Transcripts
          </span>
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-border bg-card/60">
            Deep Web Scraping
          </span>
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-border bg-card/60">
            Persistent Memory
          </span>
        </div>
      </div>
    </section>
  );
}