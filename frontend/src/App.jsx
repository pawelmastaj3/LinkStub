import { useEffect, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";

export default function App() {
  const [url, setUrl] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [links, setLinks] = useState([]);
  const [stats, setStats] = useState({ totalLinks: 0, totalClicks: 0 });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedQR, setSelectedQR] = useState(null);
  const [copiedCode, setCopiedCode] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [linkToDelete, setLinkToDelete] = useState(null);

  async function fetchLinks() {
    try {
      const res = await fetch(`${API_URL}/api/links`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to fetch links from backend");
        return;
      }
      setLinks(Array.isArray(data) ? data : []);
      setError("");
    } catch {
      setError("Failed to connect to backend (is it running on port 3000?)");
    }
  }

  async function fetchStats() {
    try {
      const res = await fetch(`${API_URL}/api/stats`);
      const data = await res.json();
      setStats(data);
    } catch {
      setError("Failed to fetch stats from backend");
    }
  }

  useEffect(() => {
    fetchLinks();
  }, []);

  useEffect(() => {
    fetchStats();
  }, [links]);

  useEffect(() => {
    if (!selectedQR && !linkToDelete) return;
    function handleKeyDown(e) {
      if (e.key === "Escape") {
        setSelectedQR(null);
        setLinkToDelete(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedQR, linkToDelete]);

  const query = searchQuery.trim().toLowerCase();
  const filteredLinks = query
    ? links.filter(
        (link) =>
          link.shortUrl.toLowerCase().includes(query) ||
          link.originalUrl.toLowerCase().includes(query)
      )
    : links;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch(`${API_URL}/api/links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, customCode }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Something went wrong while shortening the link");
        return;
      }

      setLinks((prev) => [data, ...prev]);
      setUrl("");
      setCustomCode("");
    } catch {
      setError("Failed to connect to backend");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(code) {
    const res = await fetch(`${API_URL}/api/links/${code}`, {
      method: "DELETE",
    });

    if (res.ok) {
      setLinks((prev) => prev.filter((item) => item.code !== code));
    }
  }

  async function confirmDelete() {
    if (!linkToDelete) return;
    await handleDelete(linkToDelete.code);
    setLinkToDelete(null);
  }

  async function handleCopy(shortUrl, code) {
    try {
      await navigator.clipboard.writeText(shortUrl);
      setCopiedCode(code);
      setTimeout(() => {
        setCopiedCode((current) => (current === code ? null : current));
      }, 2000);
    } catch (err) {
      console.error("Failed to copy to clipboard:", err);
    }
  }

  return (
    <main className="page">
      <header className="hero">
        <div className="brand">
          <span className="brand-tag">URL Shortener &amp; QR</span>
          <h1 className="brand-title">LinkStub</h1>
        </div>

        <div className="stats-strip" aria-label="Statystyki">
          <div className="stat-box">
            <span className="stat-label">Links</span>
            <strong className="stat-value">{stats.totalLinks}</strong>
          </div>
          <div className="stat-box">
            <span className="stat-label">Clicks</span>
            <strong className="stat-value stat-accent">{stats.totalClicks}</strong>
          </div>
        </div>
      </header>

      <form className="composer" onSubmit={handleSubmit}>
        <input
          className="field field-url"
          type="text"
          placeholder="Paste a URL, e.g. https://github.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <input
          className="field field-slug"
          type="text"
          placeholder="Your custom slug"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={customCode}
          onChange={(e) => setCustomCode(e.target.value)}
        />
        <button className="btn btn-primary" type="submit" disabled={loading}>
          {loading ? "Shortening..." : "Shorten →"}
        </button>
      </form>

      <div className="toolbar">
        <input
          className="field field-search"
          type="text"
          placeholder="Search by URL or slug..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <span className="count-pill">
          {filteredLinks.length} / {links.length}
        </span>
      </div>

      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}

      {filteredLinks.length === 0 ? (
        <div className="empty-state">
          {query
            ? `No links matching „${searchQuery}”.`
            : "You don't have any shortened links yet — paste the first URL above."}
        </div>
      ) : (
        <section className="ticket-list" aria-label="Lista linków">
          {filteredLinks.map((link) => (
            <article className="ticket" key={link.code}>
              <div className="ticket-main">
                <div className="ticket-top">
                  <a
                    className="ticket-link"
                    href={link.shortUrl}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setTimeout(fetchLinks, 500)}
                  >
                    {link.shortUrl}
                  </a>
                  <span className="clicks-badge">
                    {link.clicks} {link.clicks === 1 ? "click": "clicks" }
                  </span>
                </div>

                <p className="ticket-url" title={link.originalUrl}>
                  {link.originalUrl}
                </p>

                <div className="ticket-actions">
                  <button
                    type="button"
                    className={`btn btn-small ${copiedCode === link.code ? "btn-copied" : ""}`}
                    onClick={() => handleCopy(link.shortUrl, link.code)}
                  >
                    {copiedCode === link.code ? "✓ Copied" : "Copy"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-small btn-ghost-danger"
                    onClick={() => setLinkToDelete(link)}
                  >
                    Delete
                  </button>
                </div>
              </div>

              <button
                type="button"
                className="ticket-stub"
                onClick={() => setSelectedQR(link)}
                title="Enlarge QR code"
              >
                <img
                  className="qr-thumb"
                  src={link.qrCode}
                  alt={`QR dla ${link.code}`}
                  width={76}
                  height={76}
                />
                <span className="qr-caption">Enlarge</span>
              </button>
            </article>
          ))}
        </section>
      )}

      {selectedQR && (
        <div className="modal-backdrop" onClick={() => setSelectedQR(null)}>
          <div
            className="modal-card modal-qr"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="qr-large-wrap">
              <img
                className="qr-large"
                src={selectedQR.qrCode}
                alt={`Powiększony kod QR dla ${selectedQR.code}`}
              />
            </div>
            <p className="modal-code-line" title={selectedQR.originalUrl}>
              {selectedQR.shortUrl}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setSelectedQR(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {linkToDelete && (
        <div className="modal-backdrop" onClick={() => setLinkToDelete(null)}>
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="modal-icon" aria-hidden="true">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 6h18" />
                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                  <line x1="10" y1="11" x2="10" y2="17" />
                  <line x1="14" y1="11" x2="14" y2="17" />
                </svg>
              </div>
              <div>
                <h3 id="delete-modal-title" className="modal-title">
                  Delete Link?
                </h3>
                <p className="modal-subtitle">
                  This action cannot be undone. The link will stop working.
                </p>
              </div>
            </div>

            <div className="modal-preview">
              <span className="modal-code">/{linkToDelete.code}</span>
              <p className="modal-url" title={linkToDelete.originalUrl}>
                {linkToDelete.originalUrl}
              </p>
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setLinkToDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={confirmDelete}
              >
                Delete link
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}