import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      if (friendly.includes('Quota exceeded')) {
        friendly =
          'Daily Firebase free-tier quota has been reached. Quota resets automatically at midnight Pacific.';
      } else if (friendly.startsWith('{')) {
        try {
          const parsed = JSON.parse(friendly);
          friendly = `Database access issue (${parsed.operationType || 'request'} on ${parsed.path || 'unknown'}): ${parsed.error || 'Permission denied.'}`;
        } catch {
          // Keep original message
        }
      }

      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8FAFC] dark:bg-[#001A2E] text-[#1E293B] dark:text-slate-100">
          <div className="max-w-md w-full bg-white dark:bg-[#06192E] border border-[#CBD5E1] dark:border-sky-400/25 rounded-lg p-6 space-y-4">
            <h1 className="font-display text-lg font-bold text-[#0F172A] dark:text-white">
              Something went wrong
            </h1>
            <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed break-words">
              {friendly}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer"
            >
              Reload Portal
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
