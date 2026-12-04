import React from "react";
import Link from "next/link";
import { KairosLogo } from "@/components/brand/kairos-logo";
import { GithubIcon } from "./brand-icons";
import { DOCS_URL, GITHUB_URL } from "./links";

const FOOTER_COLUMNS: { heading: string; links: { label: string; href: string }[] }[] = [
  {
    heading: "Product",
    links: [
      { label: "Features", href: "/#features" },
      { label: "Workflow", href: "/#workflow" },
      { label: "Pricing", href: "/pricing" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { label: "Support", href: "/support" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
  {
    heading: "Account",
    links: [
      { label: "Sign in", href: "/login" },
      { label: "Sign up", href: "/signup" },
      { label: "Dashboard", href: "/dashboard" },
      { label: "Billing", href: "/settings/billing" },
    ],
  },
];

const SCENE_IMAGES = {
  wide: {
    back: "/landing/footer-valley-wide.webp",
    front: "/landing/footer-valley-wide-front.webp",
  },
  tall: {
    back: "/landing/footer-valley-tall.webp",
    front: "/landing/footer-valley-tall-front.webp",
  },
};

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="kairos-footer relative isolate overflow-hidden">
      <div className="kairos-section-wrap kairos-footer-content relative z-10">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)] lg:gap-16">
          <div className="max-w-sm">
            <Link href="/" className="flex h-fit items-center" aria-label="Kairos home">
              <KairosLogo
                size={30}
                textSize="text-[22px]"
                textColor="text-foreground"
                iconClassName="text-primary"
                subtitle="Knowledge workspace"
              />
            </Link>

            <p className="kairos-footer-statement">
              Everything you know, in one intelligent workspace.
            </p>
            <p className="kairos-footer-description">
              Kairos turns documents, pages and transcripts into cited answers,
              study material and a podcast you can interrupt.
            </p>
          </div>

          <nav
            aria-label="Footer"
            className="grid grid-cols-2 gap-x-6 gap-y-9 sm:grid-cols-3 sm:gap-x-8"
          >
            {FOOTER_COLUMNS.map((column) => (
              <div key={column.heading}>
                <h2 className="kairos-footer-heading">{column.heading}</h2>
                <ul className="mt-4 flex flex-col gap-2">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <Link href={link.href} className="kairos-footer-link">
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="kairos-footer-bottom">
          <span>&copy; {year} Kairos. Your sources stay yours.</span>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noreferrer noopener"
              className="transition-colors hover:text-primary motion-reduce:transition-none"
            >
              Documentation
            </a>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer noopener"
              aria-label="Kairos on GitHub"
              className="inline-flex transition-colors hover:text-primary motion-reduce:transition-none"
            >
              <GithubIcon />
            </a>
          </div>
        </div>
      </div>

      <div aria-hidden="true" className="kairos-footer-scene">
        <picture className="kairos-footer-scene-bg-layer">
          <source media="(min-width: 768px)" srcSet={SCENE_IMAGES.wide.back} />
          <img
            src={SCENE_IMAGES.tall.back}
            alt=""
            className="kairos-footer-scene-bg"
            draggable={false}
            loading="lazy"
            decoding="async"
          />
        </picture>

        <span className="kairos-footer-wordmark">KAIROS</span>

        <picture className="kairos-footer-scene-front-layer">
          <source media="(min-width: 768px)" srcSet={SCENE_IMAGES.wide.front} />
          <img
            src={SCENE_IMAGES.tall.front}
            alt=""
            className="kairos-footer-scene-front"
            draggable={false}
            loading="lazy"
            decoding="async"
          />
        </picture>

        <div className="kairos-footer-scene-tint" />
        <div className="kairos-footer-scene-fade" />
      </div>
    </footer>
  );
}
