import React from "react";
import { ScrollReveal } from "./scroll-motion";

interface UseCase {
  id: string;
  title: string;
  body: string;
}

const USE_CASES: UseCase[] = [
  {
    id: "01",
    title: "Research and Academic Work",
    body:
      "Bring research papers, academic PDFs, reports and reference documents into one organised workspace. Ask questions across multiple sources, compare findings, extract important information and explore connections between documents.",
  },
  {
    id: "02",
    title: "Learning and Exam Preparation",
    body:
      "Upload lecture notes, textbooks, study materials and reference PDFs. Generate understandable explanations, summaries, revision notes and study questions from the provided material.",
  },
  {
    id: "03",
    title: "Professional Document Analysis",
    body:
      "Analyse lengthy reports, proposals, technical documents and business materials. Extract key points, locate relevant information, compare documents and reduce time spent on manual reading.",
  },
  {
    id: "04",
    title: "Personal Knowledge Management",
    body:
      "Create separate workspaces for projects, subjects, research topics and ongoing work. Keep documents and conversations organised by context instead of scattering information across different tools.",
  },
  {
    id: "05",
    title: "Research-to-Writing Workflow",
    body:
      "Use collected materials to produce structured summaries, outlines and written artifacts. Retain references to the original material wherever supported by the application.",
  },
  {
    id: "06",
    title: "Interactive Knowledge Exploration",
    body:
      "Ask follow-up questions about uploaded and imported sources. Explore information conversationally and receive answers grounded in the workspace's available material.",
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
                key={useCase.id}
                className="grid gap-4 border-b border-border py-7 last:border-0 md:grid-cols-[64px_minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-8 md:py-8"
              >
                <span className="font-mono text-[11px] tracking-[0.18em] text-processing-deep">
                  {useCase.id}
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