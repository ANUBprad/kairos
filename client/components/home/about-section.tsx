import React from "react";
import { Check } from "lucide-react";

const PRINCIPLES = [
  {
    title: "Evidence over guesswork",
    description:
      "Every answer is written against the material you supplied, with citations you can open and check.",
  },
  {
    title: "Your sources stay yours",
    description:
      "Workspaces are isolated by identity. Your documents and conversations are never mixed with anyone else's.",
  },
  {
    title: "Built for real work",
    description:
      "Research, revision, analysis and creation happen in one place instead of scattered across tools.",
  },
];

export function About() {
  return (
    <section
      id="about"
      className="scroll-mt-24 border-t border-white/10 bg-[#0b0d10] py-20 text-white sm:py-24 lg:py-28"
      aria-labelledby="about-heading"
      style={{ scrollMarginTop: "80px" }}
    >
      <div className="kairos-section-wrap">
        <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.22em] text-primary">
              About Kairos
            </p>
            <h2
              id="about-heading"
              className="kairos-editorial-title mt-5 text-[34px] leading-[1.05] text-white sm:text-[44px] lg:text-[52px]"
            >
              Knowledge should stay
              <br />
              <span className="text-primary">connected to its source.</span>
            </h2>
          </div>

          <div className="max-w-[600px] space-y-5">
            <p className="text-[15px] leading-[1.75] text-white/70">
              Kairos began with a simple frustration: the tools that helped us
              collect information rarely helped us understand it. Notes lived in
              one place, documents in another, and the answer we needed was
              somewhere in between — without a trail back to where it came from.
            </p>
            <p className="text-[15px] leading-[1.75] text-white/70">
              So we built a workspace where sources, questions and outputs stay
              together. Upload what you are working with, ask across all of it,
              and follow every claim back to the passage that supports it.
            </p>
            <p className="text-[15px] leading-[1.75] text-white/70">
              The goal is not more AI. It is less time spent re-finding what you
              already know, and more confidence in what you do with it.
            </p>

            <ul className="mt-8 space-y-5 border-t border-white/10 pt-8">
              {PRINCIPLES.map((principle) => (
                <li key={principle.title} className="flex gap-4">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/10 text-primary"
                  >
                    <Check className="size-3.5" />
                  </span>
                  <div>
                    <h3 className="font-serif text-[17px] text-white">
                      {principle.title}
                    </h3>
                    <p className="mt-1 text-[14px] leading-[1.65] text-white/60">
                      {principle.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
