"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

interface CtaSectionProps {
  isAuthenticated?: boolean;
}

export function CtaSection({ isAuthenticated = false }: CtaSectionProps) {
  return (
    <section className="relative py-24 md:py-32 lg:py-40 overflow-hidden bg-[color:var(--background)] dark:bg-[color:var(--background)] text-[color:var(--foreground)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative">
        {/* Editorial Content */}
        <div className="text-center max-w-2xl sm:max-w-3xl mx-auto">
          <h2 className="kairos-editorial-title mt-4 text-[34px] sm:text-[46px] font-normal leading-relaxed">
            Your collective
            <br />
            knowledge is your
            <br />
            unique asset
          </h2>

          <p className="mt-6 text-sm sm:text-base md:text-lg text-stone-600 dark:text-stone-400 font-normal tracking-normal max-w-md mx-auto">
            But it's scattered and inaccessible
          </p>

          {/* Sleek Minimal Interactive Action */}
          <div className="mt-9 flex items-center justify-center">
            <Link
              href="/dashboard"
              className="group inline-flex items-center gap-2.5 px-6 py-3 rounded-full bg-[#1c1917] dark:bg-[#f7f5f2] text-[#f7f5f2] dark:text-[#1c1917] text-xs sm:text-sm font-medium hover:opacity-90 active:scale-[0.98] transition-all shadow-md hover:shadow-lg"
            >
              <span>{isAuthenticated ? "Go to Your Dashboard" : "Connect Your Knowledge"}</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}