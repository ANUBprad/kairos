"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { KairosLogo } from "@/components/brand/kairos-logo";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { cn } from "@/lib/utils";
import { GithubIcon } from "./brand-icons";
import { DOCS_URL, GITHUB_URL } from "./links";

interface SiteNavProps {
  isAuthenticated?: boolean;
}

const NAV_LINKS = [
  { href: "/#product", label: "Product" },
  { href: "/#features", label: "Features" },
  { href: "/#workflow", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
];

export function SiteNav({ isAuthenticated = false }: SiteNavProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const [showDashboardCta, setShowDashboardCta] = useState(false);

  useEffect(() => {
    // Use IntersectionObserver to track hero section visibility
    const observer = new IntersectionObserver(
      ([entry]) => {
        // When hero goes out of view (scrolled past), show Dashboard CTA
        setShowDashboardCta(!entry.isIntersecting);
      },
      {
        root: null,
        rootMargin: "0px",
        threshold: 0,
      }
    );

    const heroElement = document.getElementById("landing-hero");
    if (heroElement) {
      observer.observe(heroElement);
    }

    return () => {
      if (heroElement) {
        observer.unobserve(heroElement);
      }
    };
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isMenuOpen]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => {
      if (media.matches) setIsMenuOpen(false);
    };

    closeOnDesktop();
    media.addEventListener("change", closeOnDesktop);
    return () => media.removeEventListener("change", closeOnDesktop);
  }, []);

  const ctaHref = isAuthenticated ? "/dashboard" : "/signup";
  const ctaLabel = isAuthenticated ? "Dashboard" : "Get started";
  const closeMenu = () => setIsMenuOpen(false);

  return (
    <header
      className={cn("kairos-nav fixed inset-x-0 top-0 z-50")}
      data-open={isMenuOpen}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-full focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg"
      >
        Skip to content
      </a>

      <div className="kairos-section-wrap flex h-16 items-center justify-between gap-3">
        <Link href="/" aria-label="Kairos home" className="flex shrink-0 items-center">
          <KairosLogo
            size={26}
            textSize="text-[17px]"
            textColor="text-foreground"
            iconClassName="text-primary"
          />
        </Link>

        <nav
          className="hidden items-center gap-6 lg:flex xl:gap-8"
          aria-label="Main navigation"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.label}
              href={link.href}
              className="text-[13px] font-medium text-foreground-secondary transition-colors hover:text-primary"
            >
              {link.label}
            </Link>
          ))}
          <a
            href={DOCS_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-[13px] font-medium text-foreground-secondary transition-colors hover:text-primary"
          >
            Docs
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </a>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer noopener"
            aria-label="Kairos on GitHub"
            className="hidden text-foreground-secondary transition-colors hover:text-primary md:inline-flex"
          >
            <GithubIcon />
          </a>

          <div className="[&_button]:border-border [&_button]:bg-surface/70 [&_button]:text-foreground [&_button]:hover:bg-surface-hover">
            <ThemeToggle />
          </div>

          {!isAuthenticated ? (
            <Link
              href="/login"
              className="hidden rounded-full px-3 py-2 text-[13px] font-medium text-foreground-secondary transition-colors hover:text-primary sm:inline-flex"
            >
              Sign in
            </Link>
          ) : null}

          <Link
            href={ctaHref}
            className="kairos-button kairos-button-primary hidden px-4 py-2 text-[13px] sm:inline-flex"
          >
            {ctaLabel}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>

          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setIsMenuOpen((open) => !open)}
            aria-label={isMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={isMenuOpen}
            aria-controls="mobile-navigation"
            className="inline-flex size-9 items-center justify-center rounded-full border border-border bg-surface/70 text-foreground transition-colors hover:bg-surface-hover hover:text-primary lg:hidden"
          >
            {isMenuOpen ? (
              <X className="size-4" aria-hidden="true" />
            ) : (
              <Menu className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <div
        className="lg:hidden"
        aria-hidden={!isMenuOpen}
        inert={!isMenuOpen}
      >
        <div className="kairos-nav-drawer" data-open={isMenuOpen}>
          <div>
            <nav
              id="mobile-navigation"
              className="border-t border-border bg-background/90 px-5 pb-5 pt-3 backdrop-blur-xl"
              aria-label="Mobile navigation"
            >
              <div className="mx-auto flex max-w-6xl flex-col gap-0.5">
                {NAV_LINKS.map((link) => (
                  <Link
                    key={link.label}
                    href={link.href}
                    onClick={closeMenu}
                    className="rounded-xl px-3 py-2.5 text-sm font-medium text-foreground-secondary transition-colors hover:bg-surface-hover hover:text-primary"
                  >
                    {link.label}
                  </Link>
                ))}
                <a
                  href={DOCS_URL}
                  target="_blank"
                  rel="noreferrer noopener"
                  onClick={closeMenu}
                  className="flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-foreground-secondary transition-colors hover:bg-surface-hover hover:text-primary"
                >
                  Docs
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </a>
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noreferrer noopener"
                  onClick={closeMenu}
                  className="flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium text-foreground-secondary transition-colors hover:bg-surface-hover hover:text-primary"
                >
                  GitHub
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </a>

                <div className="mt-3 flex flex-col gap-2 border-t border-border pt-4">
                  {!isAuthenticated ? (
                    <Link
                      href="/login"
                      onClick={closeMenu}
                      className="kairos-button kairos-button-secondary justify-between rounded-xl px-3 py-2.5 text-sm"
                    >
                      Sign in
                      <ArrowUpRight className="size-4" aria-hidden="true" />
                    </Link>
                  ) : null}
                  <Link
                    href={ctaHref}
                    onClick={closeMenu}
                    className="kairos-button kairos-button-primary justify-between rounded-xl px-3 py-2.5 text-sm"
                  >
                    {ctaLabel}
                    <ArrowUpRight className="size-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </nav>
          </div>
        </div>
      </div>
    </header>
  );
}
