"use client";

import React, { useEffect, useLayoutEffect, useRef } from "react";
import { ScrollReveal } from "./scroll-motion";

interface UseCase {
  number: string;
  title: string;
  description: string;
}

const USE_CASES: UseCase[] = [
  {
    number: "01",
    title: "Research and Academic Work",
    description:
      "Bring research papers, academic PDFs, reports and reference documents into a single, organised workspace. Ask questions across multiple sources, compare findings, extract the passages that matter and follow the connections between documents without losing track of where each idea came from.",
  },
  {
    number: "02",
    title: "Learning and Exam Preparation",
    description:
      "Upload lecture notes, textbooks and study materials, then turn them into clear explanations, concise summaries, revision notes, flashcards and practice quizzes. Every explanation stays anchored to the material you provided, so revising is faster and more reliable.",
  },
  {
    number: "03",
    title: "Professional Document Analysis",
    description:
      "Work through lengthy reports, proposals, technical documents and business materials without reading every page end to end. Surface key points, locate specific information, compare documents side by side and find the right passage instantly across your entire library.",
  },
  {
    number: "04",
    title: "Personal Knowledge Management",
    description:
      "Keep separate workspaces for projects, subjects, research topics and ongoing work. Instead of scattering information across tools, your documents and conversations stay organised by context and remain searchable within the workspace they belong to.",
  },
  {
    number: "05",
    title: "Content and Media Research",
    description:
      "Bring pages, YouTube transcripts and other supported content into a searchable research workspace. Review what a source actually says, ask questions directly against it and keep media research alongside everything else you are working with.",
  },
  {
    number: "06",
    title: "Knowledge Creation and Retention",
    description:
      "Transform the source material you have already gathered into summaries, study material, podcasts, flashcards and other useful knowledge artifacts. Build once from trusted evidence and reuse it whenever you need to understand, revise or share what you have learned.",
  },
];

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Reveals a use-case block once, in the direction opposite its alignment:
 * a left-aligned heading travels in from the right, and a right-aligned
 * heading travels in from the left.
 */
function UseCaseReveal({
  direction,
  children,
}: {
  direction: "left" | "right";
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useIsomorphicLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let observer: IntersectionObserver | undefined;

    const show = () => {
      element.dataset.visible = "true";
      observer?.disconnect();
    };

    const configure = () => {
      observer?.disconnect();

      if (media.matches || typeof IntersectionObserver === "undefined") {
        show();
        return;
      }

      element.dataset.visible = "false";
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) show();
        },
        { threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
      );
      observer.observe(element);
    };

    configure();
    media.addEventListener("change", configure);

    return () => {
      media.removeEventListener("change", configure);
      observer?.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      data-visible="true"
      data-direction={direction}
      className="use-case-reveal"
    >
      {children}
    </div>
  );
}

export function UseCases() {
  return (
    <section
      id="usage"
      className="scroll-mt-24 border-t border-border bg-background py-24 sm:py-28 lg:py-32"
    >
      <div className="kairos-section-wrap">
        <div className="max-w-3xl">
          <p className="kairos-kicker">Use cases</p>
          <h2 className="kairos-editorial-title mt-5 text-[34px] leading-[1.04] sm:text-[46px] lg:text-[56px]">
            For the work that starts with a question.
          </h2>
        </div>

        <div className="mt-16 flex flex-col gap-16 sm:mt-20 sm:gap-20 lg:gap-24">
          {USE_CASES.map((useCase, index) => {
            const alignRight = index % 2 === 1;

            return (
              <UseCaseReveal
                key={useCase.number}
                direction={alignRight ? "left" : "right"}
              >
                <article
                  className={
                    alignRight
                      ? "ml-auto max-w-[540px] text-right"
                      : "max-w-[540px] text-left"
                  }
                >
                  <div
                    className={
                      alignRight
                        ? "flex items-center justify-end gap-3"
                        : "flex items-center gap-3"
                    }
                  >
                    {alignRight ? (
                      <>
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.22em] text-primary">
                          Feature {useCase.number}
                        </span>
                        <span
                          aria-hidden="true"
                          className="block h-px w-10 shrink-0 bg-primary/70"
                        />
                      </>
                    ) : (
                      <>
                        <span
                          aria-hidden="true"
                          className="block h-px w-10 shrink-0 bg-primary/70"
                        />
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.22em] text-primary">
                          Feature {useCase.number}
                        </span>
                      </>
                    )}
                  </div>

                  <h3 className="kairos-editorial-title mt-5 text-[26px] leading-[1.08] text-foreground sm:text-[30px] lg:text-[34px]">
                    {useCase.title}
                  </h3>

                  <p
                    className={
                      alignRight
                        ? "ml-auto mt-4 max-w-[520px] text-[14.5px] leading-[1.7] text-muted-foreground sm:text-[15px]"
                        : "mt-4 max-w-[520px] text-[14.5px] leading-[1.7] text-muted-foreground sm:text-[15px]"
                    }
                  >
                    {useCase.description}
                  </p>
                </article>
              </UseCaseReveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
