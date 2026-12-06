"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KairosLogo } from "@/components/brand/kairos-logo";
import { ChevronDown } from "lucide-react";
import { WorkspaceIcon } from "./notebook-icon-picker";
import { useWorkspace } from "../hooks/use-workspace";
import { cn } from "@/lib/utils";
import { ThemeLoader } from "@/components/ui/theme-loader";
import { UserAvatar } from "@/components/ui/user-avatar";

interface WorkspaceHeaderProps {
  workspace: import("../hooks/use-workspace").WorkspaceDetail | null;
  sourcesCount: number;
  onUpdateTitle?: (title: string) => Promise<unknown>;
}

export function WorkspaceHeader({
  workspace,
  sourcesCount,
}: WorkspaceHeaderProps) {
  const router = useRouter();

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const workspaceId = workspace?.id || "";

  // Close dropdowns on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <header
      className="z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md sm:px-6"
    >
      {/* Left: Kairos logo + Workspace Switcher Dropdown */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <Link
          href="/dashboard"
          aria-label="Kairos dashboard"
          title="Go to Dashboard"
          className="flex shrink-0 items-center gap-2 rounded-lg"
        >
          <KairosLogo size={22} textSize="text-base" textColor="text-foreground" textClassName="hidden sm:inline" />
        </Link>

        <div className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />

        {/* Workspace Dropdown Switcher */}
        <div className="relative min-w-0" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            className="flex max-w-[140px] items-center gap-1.5 rounded-xl border border-border bg-panel px-2 py-1.5 text-foreground shadow-[var(--shadow-panel)] transition-colors hover:bg-brand-quiet sm:max-w-[240px] sm:gap-2 sm:px-2.5 md:max-w-[320px]"
            title="Switch Workspace"
            aria-expanded={isDropdownOpen}
          >
            <WorkspaceIcon
              value={workspace?.icon}
              size={18}
              className="shrink-0 text-brand"
            />
            <span className="truncate text-xs font-semibold sm:text-sm">
              {workspace?.title || "Untitled Notebook"}
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-muted-foreground",
                isDropdownOpen && "rotate-180"
              )}
              aria-hidden="true"
            />
          </button>

          {/* Dropdown Menu */}
          {isDropdownOpen && (
            <div className="kairos-panel absolute left-0 top-full z-50 mt-2 w-72 animate-fadeIn motion-reduce:animate-none space-y-1 p-2">
              <div className="flex items-center justify-between border-b border-border px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span>Switch Notebook</span>
                <span className="font-mono text-[10px] normal-case tracking-normal">{sourcesCount} total</span>
              </div>

              {/* Workspaces List */}
              <div className="max-h-64 overflow-y-auto space-y-1 py-1">
                {/* Workspaces would be populated by the parent component */}
              </div>

              {/* Footer Actions */}
              <div className="space-y-1 border-t border-border pt-1.5">
                <Link
                  href={`/workspace/${workspaceId}/settings`}
                  onClick={() => setIsDropdownOpen(false)}
                  className="flex w-full items-center justify-center rounded-lg py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-brand-soft hover:text-brand"
                >
                  Notebook settings
                </Link>
                <Link
                  href="/dashboard"
                  onClick={() => setIsDropdownOpen(false)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-brand-soft hover:text-brand"
                >
                  <svg
                    className="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M3 12l2-2h2L15 12l2 2L3 12zM3 20l2-2h2L15 20l2-2L3 20zM3 8l2-2h2l2 2L3 8z" />
                  </svg>
                  <span>Dashboard · All Notebooks</span>
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Middle/Right Quick Tabs & Controls */}
      <div className="flex items-center gap-2">
        {/* Theme Toggle */}
        <ThemeLoader size={20} />
      </div>
    </header>
  );
}