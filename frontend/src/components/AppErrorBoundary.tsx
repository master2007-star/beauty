import React from 'react';
import { Link } from 'react-router-dom';

type Props = { children: React.ReactNode };
type State = { failed: boolean };

export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert" className="mx-auto flex min-h-[60vh] max-w-2xl flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="text-xs font-bold uppercase tracking-widest text-rose-600">Something went wrong</p>
        <h1 className="font-editorial text-3xl font-bold text-espresso-950">Let’s get you back to your shelf.</h1>
        <p className="text-sm text-espresso-600">This page hit an unexpected error. You can try it again or return to discovery.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-espresso-800 px-5 py-3 text-xs font-bold text-ivory">Reload page</button>
          <Link to="/" onClick={() => this.setState({ failed: false })} className="rounded-xl border border-rose-200 bg-white px-5 py-3 text-xs font-bold text-espresso-800">Back to discovery</Link>
        </div>
      </section>
    );
  }
}
