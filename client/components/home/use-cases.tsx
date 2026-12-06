import React from "react";
import { ScrollReveal } from "./scroll-motion";

interface UseCase {
  number: string;
  title: string;
  body: string;
  signals: string[];
}

const USE_CASES: UseCase[] = [
  {
    number: "01",
    title: "Research and Knowledge Discovery",
    body: "Users collect reports, papers, and articles in one workspace. They can ask questions across their sources, identify connections, extract insights, and receive answers grounded in the material they've uploaded.",
    signals: ["Paper sets", "Cited notes", "Follow-up questions"],
  },
  {
    number: "02",
    title: "Learning and Study",
    body: "Students and learners can upload study material, lecture notes, PDFs, and reference documents. They can generate summaries, explanations, revision material, and study questions — all sourced from their own library.",
    signals: ["Study material", "Lecture notes", "PDFs"],
  },
  {
    number: "03",
    title: "Document Intelligence",
    body: "Users can analyse lengthy documents, extract important information, compare sources, and find specific answers without manually searching through every page. Source identity is preserved throughout.",
    signals: ["PDF", "Web pages", "Transcripts"],
  },
  {
    number: "04",
    title: "Knowledge Management",
    body: "Users can create dedicated workspaces for different projects, subjects, or research topics. Their materials remain organised and accessible within the relevant workspace, with source references intact.",
    signals: ["Workspace organisation", "Source references", "Project separation"],
  },
  {
    number: "05",
    title: "Research and Writing Support",
    body: "Users can turn collected knowledge into structured outputs, summaries, and useful written material while retaining references to the original sources. Answers retain source citations wherever supported.",
    signals: ["Studio", "Flashcards", "Podcast", "Summaries"],
  },
  {
    number: "06",
    title: "Interactive AI Assistance",
    body: "Users can ask follow-up questions and explore information across their imported materials. Each answer retains source references, allowing users to verify claims against the original passages.",
    signals: ["Cited chat", "Evidence set", "Web search toggle"],
  },
];

export function UseCases() {
  return (
    <section
      id="use-cases"
      className="border-b border-border bg-surface py-24 sm:py-28"
    >
      <div className="kairos-section-wrap">
        <ScrollReveal>
          <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-end lg:gap-16">
            <div>
              <p className="kairos-kicker">Use cases</p>
              <h2 className="kairos-editorial-title mt-4 text-[34px] sm:text-[46px]">
                For the work that starts with a question.
              </h2>
            </div>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
              Kairos stays useful from the first read to the final artifact because
              every step returns to the same evidence.
            </p>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={100}>
          <div className="mt-12 border-t border-border">
            {USE_CASES.map((useCase) => (
              <article
                key={useCase.number}
                className="grid gap-4 border-b border-border py-7 last:border-0 md:grid-cols-[64px_minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-8 md:py-8"
              >
                <span className="font-mono text-[11px] tracking-[0.18em] text-processing-deep">
                  {useCase.number}
                </span>
                <div>
                  <h3 className="font-serif text-[22px] leading-snug text-foreground sm:text-[26px]">
                    {useCase.title}
                  </h3>
                  <div className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {useCase.body}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}