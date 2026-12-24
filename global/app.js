(function () {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const utils = window.MyToolsUtils;
  const categories = window.TOOL_CATEGORIES || [];
  let page = "home";
  let query = "";
  let activeCategory = "all";

  const escape = utils.escapeHTML;
  const icon = name => '<i data-lucide="' + escape(name || "circle-help") + '"></i>';
  const refreshIcons = () => window.lucide && window.lucide.createIcons && window.lucide.createIcons();
  const availableTools = () => (window.TOOLS || []).filter(tool => tool.status === "available");
  const categoryFor = id => categories.find(category => category.id === id);
  const categoryName = id => (categoryFor(id) || {}).name || "Tools";

  function setTheme(value) {
    document.documentElement.dataset.theme = value;
    utils.write("theme", value);
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
      button.classList.toggle("active", button.dataset.themeChoice === value);
    });
  }

  function toolCard(tool) {
    const favorites = utils.read("favorites", []);
    const isFavorite = favorites.includes(tool.id);
    return '<article class="tool-card">' +
      '<div class="tool-card-top"><span class="tool-icon">' + icon(tool.icon) + '</span>' +
      '<button class="favorite-button ' + (isFavorite ? "is-favorite" : "") + '" data-favorite="' + escape(tool.id) + '" aria-label="' + (isFavorite ? "Remove from" : "Add to") + ' favorites" title="Favorite">' + icon("star") + '</button></div>' +
      '<h3>' + escape(tool.name) + '</h3><p>' + escape(tool.description) + '</p>' +
      '<div class="tool-card-bottom"><span class="tool-category-label">' + escape(categoryName(tool.category)) + '</span>' +
      '<button class="tool-open" data-open-tool="' + escape(tool.id) + '">Open tool ' + icon("arrow-up-right") + '</button></div></article>';
  }

  function emptyState(title, description, iconName) {
    return '<div class="empty-state"><div class="empty-state-icon">' + icon(iconName || "search-x") + '</div><h3>' + escape(title) + '</h3><p>' + escape(description) + '</p></div>';
  }

  function section(title, description, content, action) {
    return '<section class="section-block"><div class="section-heading"><div><h2>' + title + '</h2>' +
      (description ? '<p class="section-subtitle">' + description + '</p>' : '') + '</div>' +
      (action || '') + '</div>' + content + '</section>';
  }

  function toolCards(tools) {
    return tools.length ? '<div class="tool-grid">' + tools.map(toolCard).join("") + '</div>' :
      emptyState("No tools here yet", "New tools will appear in this collection as they become available.", "package-open");
  }

  function categoryCards() {
    return '<div class="category-grid">' + categories.map(category =>
      '<article class="category-card" role="button" tabindex="0" data-category="' + escape(category.id) + '">' +
      '<span class="category-icon">' + icon(category.icon) + '</span><h3>' + escape(category.name) +
      '</h3><p>' + escape(category.description) + '</p></article>'
    ).join("") + '</div>';
  }

  function categoryFilters() {
    const options = [{ id: "all", name: "All tools" }].concat(categories);
    return '<div class="category-filter" aria-label="Filter tools by category">' + options.map(category =>
      '<button class="filter-chip ' + (activeCategory === category.id ? "active" : "") + '" data-filter-category="' + escape(category.id) + '">' +
      escape(category.name) + '</button>'
    ).join("") + '</div>';
  }

  function matchesQuery(tool, value) {
    const haystack = [tool.name, tool.description, categoryName(tool.category), ...(tool.keywords || [])].join(" ").toLowerCase();
    return haystack.includes(value);
  }

  function renderHome(tools) {
    const favorites = utils.read("favorites", []);
    let html = "";
    if (tools.length) {
      html += section("Popular tools", "A few handy tools to get you started.", toolCards(tools.slice(0, 3)),
        '<button class="section-action" data-page="all">Explore all tools ' + icon("arrow-right") + '</button>');
    }
    html += section("Browse by category", "Find the right tool for the task.", categoryCards());
    categories.forEach(category => {
      const categoryTools = availableTools().filter(tool => tool.category === category.id);
      if (!categoryTools.length) return;
      html += section(escape(category.name), escape(category.description), toolCards(categoryTools),
        '<button class="section-action" data-category="' + escape(category.id) + '">View all ' + icon("arrow-right") + '</button>');
    });
    const favoriteTools = tools.filter(tool => favorites.includes(tool.id));
    if (favoriteTools.length) {
      html += section("Your favorites", "Your saved tools, ready when you need them.", toolCards(favoriteTools));
    }
    return html;
  }

  function render() {
    const allTools = availableTools();
    const normalizedQuery = query.trim().toLowerCase();
    let html = "";

    if (normalizedQuery) {
      const results = allTools.filter(tool => matchesQuery(tool, normalizedQuery));
      html = section("Search results", results.length + (results.length === 1 ? " tool found." : " tools found."), toolCards(results));
    } else if (page === "home") {
      html = renderHome(allTools);
    } else if (page === "all") {
      const filtered = allTools.filter(tool => activeCategory === "all" || tool.category === activeCategory);
      html = section("All tools", "Explore the complete collection of available tools.",
        categoryFilters() + '<div class="catalog-toolbar"><span class="result-count">' + filtered.length + (filtered.length === 1 ? " tool" : " tools") + '</span></div>' + toolCards(filtered));
    } else if (page === "categories") {
      html = section("Explore categories", "Choose a collection to see the tools inside.", categoryCards());
    } else if (page === "favorites") {
      const favorites = utils.read("favorites", []);
      const favoriteTools = allTools.filter(tool => favorites.includes(tool.id));
      html = section("Your favorites", "Tools you have saved for quick access.", toolCards(favoriteTools));
    } else if (page === "recent") {
      const recent = utils.read("recent", []);
      const recentTools = recent.map(id => allTools.find(tool => tool.id === id)).filter(Boolean);
      html = section("Recently used", "Pick up where you left off.", toolCards(recentTools));
    } else if (page === "settings") {
      const theme = utils.read("theme", "system");
      const ai = window.MyToolsAPI.getAISettings();
      html = '<section class="settings-card"><h3>AI provider</h3><p>Use one endpoint URL and API key for any compatible AI provider. These settings are saved only in this browser.</p>' +
        '<div class="settings-field"><label for="ai-endpoint">Endpoint URL</label><input id="ai-endpoint" type="url" placeholder="https://api.example.com/v1" value="' + escape(ai.endpoint) + '" autocomplete="url"></div>' +
        '<div class="settings-field"><label for="ai-api-key">API key</label><input id="ai-api-key" type="password" placeholder="Enter your API key" value="' + escape(ai.apiKey) + '" autocomplete="off"></div>' +
        '<div class="settings-actions"><button class="theme-option active" id="save-ai-settings">Save settings</button><button class="theme-option" id="clear-ai-settings">Clear</button></div>' +
        '<p id="ai-settings-status" class="settings-status" aria-live="polite"></p></section>' +
        '<section class="settings-card"><h3>Appearance</h3><p>Choose how My Tools looks on this device.</p><div class="theme-options">' +
        ["light", "dark", "system"].map(value => '<button class="theme-option ' + (theme === value ? "active" : "") + '" data-theme-choice="' + value + '">' + value[0].toUpperCase() + value.slice(1) + '</button>').join("") +
        '</div></section><section class="settings-card"><h3>Local activity</h3><p>Favorites, theme preference and recently used tools are stored in this browser.</p><button class="section-action" id="clear-recent">Clear recently used history</button></section>';
    } else if (page === "about") {
      html = section("About My Tools", "A growing collection of simple, useful tools for everyday work.",
        '<div class="settings-card"><h3>Get things done with less friction.</h3><p>My Tools brings handy browser-based utilities together in one place. Choose a tool, add your files when needed, and complete your task in a straightforward workspace.</p><p>Tools are added over time. Availability is shown in the collection, and favorites and recent activity stay in your browser.</p></div>');
    }

    $("#page-content").innerHTML = html;
    $("#hero").hidden = page !== "home";
    document.querySelectorAll("[data-page]").forEach(button => {
      button.classList.toggle("active", button.dataset.page === page);
    });
    refreshIcons();
  }

  function go(nextPage) {
    page = nextPage;
    query = "";
    activeCategory = "all";
    $("#global-search").value = "";
    $("#search-hint").textContent = "Try “merge PDF”, “split pages” or “convert to image”.";
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showCategory(categoryId) {
    page = "all";
    activeCategory = categoryId;
    query = "";
    $("#global-search").value = "";
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openTool(id) {
    const tool = availableTools().find(item => item.id === id);
    if (!tool || !tool.path) return;
    utils.write("recent", [id, ...utils.read("recent", []).filter(item => item !== id)].slice(0, 12));
    window.location.href = tool.path;
  }

  document.addEventListener("click", event => {
    const nav = event.target.closest("[data-page]");
    if (nav) {
      event.preventDefault();
      go(nav.dataset.page);
      return;
    }
    const favorite = event.target.closest("[data-favorite]");
    if (favorite) {
      const id = favorite.dataset.favorite;
      const current = utils.read("favorites", []);
      utils.write("favorites", current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
      render();
      return;
    }
    const open = event.target.closest("[data-open-tool]");
    if (open) {
      openTool(open.dataset.openTool);
      return;
    }
    const category = event.target.closest("[data-category]");
    if (category) {
      showCategory(category.dataset.category);
      return;
    }
    const filter = event.target.closest("[data-filter-category]");
    if (filter) {
      activeCategory = filter.dataset.filterCategory;
      render();
      return;
    }
    const themeChoice = event.target.closest("[data-theme-choice]");
    if (themeChoice) {
      setTheme(themeChoice.dataset.themeChoice);
      render();
      return;
    }
    if (event.target.id === "save-ai-settings") {
      const endpoint = $("#ai-endpoint").value.trim();
      const apiKey = $("#ai-api-key").value.trim();
      try {
        window.MyToolsAPI.saveAISettings({ endpoint, apiKey });
        $("#ai-settings-status").textContent = "AI settings saved in this browser.";
      } catch (error) {
        $("#ai-settings-status").textContent = error.message;
      }
      return;
    }
    if (event.target.id === "clear-ai-settings") {
      window.MyToolsAPI.clearAISettings();
      $("#ai-endpoint").value = "";
      $("#ai-api-key").value = "";
      $("#ai-settings-status").textContent = "AI settings cleared.";
      return;
    }
    if (event.target.id === "clear-recent") {
      utils.write("recent", []);
      render();
    }
  });

  document.addEventListener("keydown", event => {
    const category = event.target.closest && event.target.closest(".category-card[data-category]");
    if (category && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      showCategory(category.dataset.category);
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (page !== "home") go("home");
      $("#global-search").focus();
    }
    if (event.key === "Escape" && document.activeElement === $("#global-search")) {
      $("#global-search").value = "";
      query = "";
      $("#search-hint").textContent = "Try “merge PDF”, “split pages” or “convert to image”.";
      render();
    }
  });

  $("#global-search").addEventListener("input", event => {
    query = event.target.value;
    $("#search-hint").textContent = query ? "Showing matches from available tools." : "Try “merge PDF”, “split pages” or “convert to image”.";
    render();
  });

  $("#search-shortcut").addEventListener("click", () => {
    if (page !== "home") go("home");
    $("#global-search").focus();
  });

  $("#theme-cycle").addEventListener("click", () => {
    const themes = ["light", "dark", "system"];
    const current = utils.read("theme", "system");
    setTheme(themes[(themes.indexOf(current) + 1) % themes.length]);
    render();
  });

  setTheme(utils.read("theme", "system"));
  $("#year").textContent = new Date().getFullYear();
  render();
})();