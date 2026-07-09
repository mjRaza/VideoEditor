function Layout({ tabs, activeTab, onTabChange, children }) {
  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">Local Desktop Workflow</p>
          <h1>Local Interval Video Cutter</h1>
          <p className="subtitle">
            Load videos from your local input folder, cut repeating keep/remove intervals, apply
            optional transforms, then preview and export the finished result.
          </p>
        </div>
      </header>

      <nav className="tab-bar" aria-label="Main tabs">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={tab.id === activeTab ? "tab-button active" : "tab-button"}
            onClick={() => onTabChange(tab.id)}
          >
            <span className="tab-step">{tab.step}</span>
            <span>{tab.label}</span>
          </button>
        ))}
      </nav>

      <main className="content-grid">{children}</main>
    </div>
  );
}

export default Layout;
