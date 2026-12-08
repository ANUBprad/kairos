import React from "react";
import { ScrollReveal } from "./scroll-motion";

interface UseCase {
  id: string;
  title: string;
  description: string;
}

const USE_CASES: UseCase[] = [
  {
    id: "01",
    title: "Research and Academic Work",
    description:
      "Bring research papers, academic PDFs, reports and reference documents into one organised workspace. Ask questions across multiple sources, compare findings, extract important information and explore connections between documents.",
  },
  {
    id: "02",
    title: "Learning and Exam Preparation",
    description:
      "Upload lecture notes, textbooks, study materials and reference PDFs. Generate understandable explanations, summaries, revision notes and study questions from the provided material. Turn your notes into flashcards and practice quizzes without leaving the workspace.",
  },
  {
    id: "03",
    title: "Professional Document Analysis",
    description:
      "Analyse lengthy reports, proposals, technical documents and business materials. Extract key points, locate relevant information, compare documents and reduce time spent on manual reading. Find relevant passages instantly across your entire library.",
  },
  {
    id: "04",
    title: "Personal Knowledge Management",
    description:
      "Create separate workspaces for projects, subjects, research topics and ongoing work. Keep documents and conversations organised by context instead of scattering information across different tools. Your materials remain accessible and searchable within the relevant workspace.",
  },
  {
    id: "05",
    title: "Research-to-Writing Workflow",
    description:
      "Use collected materials to produce structured summaries, outlines and written artifacts. Retain references to the original material wherever supported by the application. Generate study guides, flashcards and mind maps from the same evidence you've gathered.",
  },
  {
    id: "06",
    title: "Interactive Knowledge Exploration",
    description:
      "Ask follow-up questions about uploaded and imported sources. Explore information conversationally and receive answers grounded in the workspace's available material. Trace every claim back to its source passage, timestamp or document.",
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
          <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr_1fr] lg:items-end lg:gap-16">
            <div />
            <div>
              <p className="kairos-kicker">Use cases</p>
              <h2 className="kairos-editorial-title mt-4 text-[34px] sm:text-[46px]">
                For the work that starts with a question.
              </h2>
            </div>
            <div />
          </div>
        </ScrollReveal>

        <ScrollReveal delay={100}>
          <div className="grid md:grid-cols-2 gap-6 md:gap-8">
            {USE_CASES.map((useCase) => (
              <article
                key={useCase.id}
                className="border rounded-lg p-6 hover:bg-surface/50 transition-colors border-border flex flex-col min-h-[320px]"
              >
                <h3 className="kairos-editorial-title mt-3 text-[20px] sm:text-[24px] leading-snug text-foreground">
                  {useCase.title}
                </h3>
                <p className="text-sm leading-relaxed text-muted-foreground flex-1">
                  {useCase.description}
                </p>
              </article>
            ))}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}