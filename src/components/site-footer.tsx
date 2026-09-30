import { Link } from "@tanstack/react-router";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-border">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-4 py-5 text-xs sm:flex-row sm:items-center sm:px-6">
        <p className="font-mono text-muted-foreground">
          Part of the{" "}
          <a
            href="https://honest.money"
            target="_blank"
            rel="noopener noreferrer"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            honest.money
          </a>{" "}
          ecosystem
        </p>
        <nav className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono uppercase tracking-widest text-muted-foreground">
          <Link to="/change-log" className="hover:text-foreground">Changelog</Link>
          <span aria-hidden>·</span>
          <Link to="/privacy" className="hover:text-foreground">Privacy</Link>
          <span aria-hidden>·</span>
          <Link to="/terms" className="hover:text-foreground">Terms</Link>
          <span aria-hidden>·</span>
          <Link to="/manifesto" className="hover:text-foreground">Manifesto</Link>
          <span aria-hidden>·</span>
          <Link to="/api" className="hover:text-foreground">API</Link>
          <span aria-hidden>·</span>
          <Link to="/balances" className="hover:text-foreground">Balances</Link>
          <span aria-hidden>·</span>
          <Link to="/blacklist-check" className="hover:text-foreground">Blocklist</Link>
          <span aria-hidden>·</span>
          <a
            href="https://texitcoin.org/build"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-foreground"
          >
            Build
          </a>
        </nav>
      </div>
    </footer>
  );
}
