// src/components/ErrorBoundary.js
// If a page breaks, say so plainly and offer a way back.
import { Component } from "react";

export default class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{ padding: 24, minHeight: "100vh", background: "var(--bg)", color: "var(--text)", fontFamily: "'Barlow Condensed',sans-serif", fontSize: 18, lineHeight: 1.4 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: "0 0 8px" }}>Something went wrong</h1>
        <div>Reload to carry on. Anything already saved is safe.</div>
        <button type="button" onClick={() => window.location.reload()} style={{ margin: "16px 0", minHeight: 48, padding: "8px 24px", background: "linear-gradient(135deg,#e63e00,#f07800)", border: "none", borderRadius: 10, color: "#fff", fontFamily: "inherit", fontSize: 18, fontWeight: 800, cursor: "pointer" }}>Reload</button>
        <div style={{ fontSize: 14, color: "var(--soft)", overflowWrap: "anywhere" }}>{this.state.error?.message}</div>
      </div>
    );
  }
}
