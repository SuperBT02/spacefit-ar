import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Dernier filet de sécurité : évite l'écran blanc si un module (3D, WebGL…) échoue. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Erreur non interceptée :', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto max-w-md px-6 py-24 text-center" role="alert">
        <h1 className="text-2xl font-extrabold tracking-tight">Un problème est survenu</h1>
        <p className="mt-2 text-ink-soft">
          L’affichage 3D n’a pas pu démarrer. Vérifiez que WebGL est activé dans votre navigateur, puis
          rechargez la page.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-sm font-semibold text-white"
        >
          Recharger
        </button>
      </div>
    );
  }
}
