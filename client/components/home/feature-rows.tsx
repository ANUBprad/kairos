import React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  Check,
  LibraryBig,
  MessageSquareQuote,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ScrollReveal } from "./scroll-motion";

interface Feature {
  id: string;
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  body: string;
  points: string[];
  image: {
    src: string;
    alt: string;
    width: number;
    height: number;
  };
}

const FEATURES: Feature[] = [
  {
    id: "chat",
    icon: MessageSquareQuote,
    eyebrow: "Cited chat",
    title: "A cited answer, not a confident guess.",
    body: "Every reply points back to the passage it came from — the page of the PDF, the timestamp in the video, the paragraph on the page. You can check the claim instead of trusting it.",
    points: [
      "Page, section and timestamp citations",
      "Open the evidence behind any claim",
      "Ask follow-ups in the same workspace",
    ],
    image: {
      src: "/landing/grounded-chat.png",
      alt: "Kairos chat with an answer and numbered citations to source passages",
      width: 989,
      height: 853,
    },
  },
  {
    id: "source-library",
    icon: LibraryBig,
    eyebrow: "Unified library",
    title: "Connect the sources your work already uses.",
    body: "Import from Google Drive and Notion, drop in PDFs, paste a URL, or pull a YouTube transcript. Everything lands in one library your workspace can reason over.",
    points: [
      "PDFs, pages, transcripts and Markdown",
      "Google Drive and Notion imports",
      "Workspace-scoped retrieval and citations",
    ],
    image: {
      src: "/landing/source.png",
      alt: "Kairos source library showing documents and available import options",
      width: 654,
      height: 390,
    },
  },
  {
    id: "podcast",
    icon: AudioLines,
    eyebrow: "Interrupt & ask",
    title: "A podcast you can interrupt mid-sentence.",
    body: "Pause an episode at any timestamp, ask a question, and hear an answer grounded in your notes before the show picks back up.",
    points: [
      "Pause at any point in the episode",
      "Questions answered from the same library",
      "Resume without losing the thread",
    ],
    image: {
      src: "/landing/podcast.png",
      alt: "Kairos podcast player with an interrupt-and-ask control at the current timestamp",
      width: 866,
      height: 500,
    },
  },
  {
    id: "studio",
    icon: Sparkles,
    eyebrow: "Study studio",
    title: "Study material built from the same evidence.",
    body: "Studio turns the library into summaries, key takeaways, flashcards, practice quizzes, and mind maps. Memory keeps your preferences between workspaces.",
    points: [
      "Summaries and key takeaways",
      "Flashcards, quizzes and mind maps",
      "Preferences carried across workspaces",
    ],
    image: {
      src: "/landing/studio.png",
      alt: "Kairos studio showing generated summaries, flashcards, quizzes and mind maps",
      width: 891,
      height: 679,
    },
  },
];

export function FeatureRows() {
  return (
    <section
      id="features"
      className="relative scroll-mt-24 overflow-hidden border-t border-border bg-background py-24 sm:py-28"
    >
      <div className="kairos-section-wrap relative">
        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-end lg:gap-16">
          <ScrollReveal>
            <div>
              <p className="kairos-kicker">One library, four ways to use it</p>
              <h2 className="kairos-editorial-title mt-4 text-[34px] sm:text-[46px]">
                Built for the moment research turns into understanding.
              </h2>
            </div>
          </ScrollReveal>
          <ScrollReveal delay={80}>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
              The same grounded library powers the chat, source workspace,
              podcast and study artifacts. Nothing is generated in isolation
              from your evidence.
            </p>
          </ScrollReveal>
        </div>

        <div className="mt-16 flex flex-col gap-16 sm:gap-20 lg:gap-24">
          {FEATURES.map((feature, index) => {
            const flip = index % 2 === 1;

            return (
              <article
                key={feature.id}
                id={feature.id}
                className="relative grid scroll-mt-28 gap-8 lg:grid-cols-2 lg:items-center lg:gap-16"
              >
                <div
                  aria-hidden="true"
                  className={cn(
                    "kairos-warm-orb opacity-50",
                    flip ? "-left-24 top-8" : "-right-24 top-8",
                  )}
                />

                <div className={cn("relative order-1", flip && "lg:order-2")}>
                  <div className="flex items-center gap-3">
                    <span className="inline-flex size-10 items-center justify-center rounded-xl border border-border bg-surface text-primary">
                      <feature.icon className="size-5" strokeWidth={1.6} />
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                      {String(index + 1).padStart(2, "0")} / {feature.eyebrow}
                    </span>
                  </div>

                  <h3 className="kairos-editorial-title mt-5 max-w-lg text-[28px] sm:text-[34px]">
                    {feature.title}
                  </h3>
                  <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                    {feature.body}
                  </p>

                  <ul className="mt-6 flex flex-col gap-2.5">
                    {feature.points.map((point) => (
                      <li
                        key={point}
                        className="flex items-start gap-2.5 text-[13px] text-foreground-secondary"
                      >
                        <span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-primary-border bg-primary-subtle text-primary">
                          <Check className="size-2.5" strokeWidth={2.5} aria-hidden="true" />
                        </span>
                        {point}
                      </li>
                    ))}
                  </ul>

                  <Link
                    href="#workflow"
                    className="mt-6 inline-flex items-center gap-2 text-[13px] font-semibold text-primary transition-colors hover:text-primary-hover"
                  >
                    See how it works
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </Link>
                </div>

                <div className={cn("relative order-2", flip && "lg:order-1")}>
                  <div className="kairos-shot">
                    <Image
                      src={feature.image.src}
                      alt={feature.image.alt}
                      width={feature.image.width}
                      height={feature.image.height}
                      sizes="(min-width: 1024px) 46vw, 100vw"
                      className="h-auto w-full"
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
