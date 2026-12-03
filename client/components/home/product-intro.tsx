import React from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  LibraryBig,
  MessageSquareQuote,
  Sparkles,
} from "lucide-react";
import { ScrollReveal } from "./scroll-motion";

const PILLARS = [
  {
    icon: LibraryBig,
    title: "One source library",
    body: "PDFs, web pages, transcripts and connected accounts in a single workspace.",
  },
  {
    icon: MessageSquareQuote,
    title: "Grounded answers",
    body: "Every reply stays attached to the passage, page or timestamp it came from.",
  },
  {
    icon: Sparkles,
    title: "Studio outputs",
    body: "Summaries, flashcards, quizzes and mind maps built from the same evidence.",
  },
  {
    icon: AudioLines,
    title: "Interrupt & ask",
    body: "Pause an episode at any timestamp and ask about what you just heard.",
  },
];

export function ProductIntro() {
  return (
    <section
      id="product"
      className="relative scroll-mt-24 overflow-hidden border-b border-border bg-background-secondary py-24 sm:py-28"
      aria-labelledby="product-heading"
    >
      <div
        aria-hidden="true"
        className="kairos-warm-orb -right-28 -top-36 opacity-70"
      />

      <div className="kairos-section-wrap relative">
        <div className="grid gap-12 lg:grid-cols-[0.92fr_1.08fr] lg:items-center lg:gap-20">
          <div>
            <ScrollReveal>
              <p className="kairos-kicker">The workspace</p>
              <h2
                id="product-heading"
                className="kairos-editorial-title mt-4 max-w-xl text-[34px] sm:text-[46px]"
              >
                One calm place for everything you know.
              </h2>
            </ScrollReveal>

            <ScrollReveal delay={80}>
              <p className="mt-5 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                Kairos brings your documents, pages and transcripts together,
                then reasons over that library instead of the open internet.
                Ask a question, follow the citation back to the exact passage,
                and turn the same evidence into study material or an episode
                you can interrupt.
              </p>
            </ScrollReveal>

            <div className="mt-9 grid gap-x-7 gap-y-6 sm:grid-cols-2">
              {PILLARS.map((pillar, index) => (
                <ScrollReveal key={pillar.title} delay={120 + index * 60}>
                  <div className="flex gap-3.5">
                    <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-primary">
                      <pillar.icon className="size-4" strokeWidth={1.7} />
                    </span>
                    <div>
                      <h3 className="text-[13px] font-semibold text-foreground">
                        {pillar.title}
                      </h3>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                        {pillar.body}
                      </p>
                    </div>
                  </div>
                </ScrollReveal>
              ))}
            </div>

            <ScrollReveal delay={360}>
              <Link
                href="#features"
                className="mt-9 inline-flex items-center gap-2 text-sm font-semibold text-primary transition-colors hover:text-primary-hover"
              >
                See the capabilities
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </ScrollReveal>
          </div>

          <ScrollReveal delay={140}>
            <figure className="relative mx-auto max-w-[34rem] lg:max-w-none">
              <div className="relative pb-10 pl-0 sm:pl-8">
                <div className="kairos-shot">
                  <Image
                    src="/landing/grounded-chat.png"
                    alt="Kairos chat answering a question with numbered citations to the source passages"
                    width={989}
                    height={853}
                    sizes="(min-width: 1024px) 48vw, 100vw"
                    className="h-auto w-full"
                  />
                </div>

                <div className="kairos-shot-inset bottom-0 left-0 w-[62%] max-w-[22rem] sm:left-0">
                  <Image
                    src="/landing/source.png"
                    alt="Kairos source library listing imported documents alongside import options"
                    width={654}
                    height={390}
                    sizes="(min-width: 1024px) 26vw, 60vw"
                    className="h-auto w-full"
                  />
                </div>
              </div>

              <figcaption className="mt-3 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-muted-foreground">
                Grounded chat and the source library, from the live product
              </figcaption>
            </figure>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
}
