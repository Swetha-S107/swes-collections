import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('SWES COLLECTIONS ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FCF9F7] text-[#2D2226] flex items-center justify-center px-6">
          <div className="max-w-md w-full bg-white border border-[#E6D3D8] p-8 text-center">
            <h2 className="font-serif text-3xl font-medium mb-3">Something paused gracefully</h2>
            <p className="text-sm text-[#6B555B] mb-6 leading-relaxed">
              We encountered an issue while rendering this view. Refreshing the page usually resolves it.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-6 py-2.5 bg-[#A94B65] text-white text-sm font-medium hover:bg-[#8D3A51] transition-colors cursor-pointer"
            >
              Reload Storefront
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
