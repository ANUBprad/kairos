import React from "react";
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

export function UseCases() {
  return (
    <section
      id="features"
      className="scroll-mt-24 border-t border-border bg-background py-24 sm:py-28 lg:py-32"
    >
      <div className="kairos-section-wrap">
        <ScrollReveal>
          <div className="max-w-3xl">
            <p className="kairos-kicker">Use cases</p>
            <h2 className="kairos-editorial-title mt-5 text-[34px] leading-[1.04] sm:text-[46px] lg:text-[56px]">
              For the work that starts with a question.
            </h2>
          </div>
        </ScrollReveal>

        <div className="mt-16 flex flex-col gap-16 sm:mt-20 sm:gap-24 lg:gap-28">
          {USE_CASES.map((useCase) => (
            <ScrollReveal key={useCase.number} delay={80}>
              <article className="max-w-4xl">
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="block h-px w-10 shrink-0 bg-primary/70"
                  />
                  <span className="font-mono text-[11px] uppercase tracking-[0.22em] text-primary">
                    Feature {useCase.number}
                  </span>
                </div>

                <h3 className="kairos-editorial-title mt-6 text-[30px] leading-[1.05] text-foreground sm:text-[42px] lg:text-[54px]">
                  {useCase.title}
                </h3>

                <p className="mt-6 max-w-2xl text-base leading-[1.8] text-muted-foreground sm:mt-7 sm:text-[1.0625rem]">
                  {useCase.description}
                </p>
              </article>
            </ScrollReveal>
          ))}
        </div>
      </div>
    </section>
  );
}
