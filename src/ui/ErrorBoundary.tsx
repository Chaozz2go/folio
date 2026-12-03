import { Component, type ErrorInfo, type ReactNode } from "react";
import { House, RotateCcw, TriangleAlert } from "lucide-react";

interface Props {
  children: ReactNode;
  /** Another view (or page) starts afresh. */
  resetKey: string;
  onHome(): void;
}

interface State {
  error: Error | null;
  key: string;
}

/**
 * A view that breaks while drawing shows a note instead of taking the whole window with it:
 * the frame (navigation, tabs) stays usable, and nothing typed elsewhere is lost.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Folio: Ansicht abgestürzt", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="view-broken" role="alert">
        <TriangleAlert size={28} strokeWidth={1.5} />
        <h2>Diese Ansicht ließ sich nicht anzeigen.</h2>
        <p>Deine Bücher sind nicht betroffen. Du kannst es noch einmal versuchen oder zur Startseite gehen.</p>
        <code>{error.message}</code>
        <div className="view-broken-actions">
          <button type="button" className="btn-secondary" onClick={() => this.setState({ error: null })}>
            <RotateCcw size={16} /> Erneut versuchen
          </button>
          <button type="button" className="btn-primary" onClick={this.props.onHome}>
            <House size={16} /> Zur Startseite
          </button>
        </div>
      </div>
    );
  }
}
