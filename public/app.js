/* PulseFeed — Shared Frontend Helpers */
const Pulse = (() => {
  const TOKEN_KEY = 'pulsefeed_token';
  let currentUser = null;

  function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initials(name) {
    return String(name || '?').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  }

  function timeAgo(sqliteDate) {
    const dt = new Date(String(sqliteDate).replace(' ', 'T') + (String(sqliteDate).endsWith('Z') ? '' : 'Z'));
    const secs = Math.max(1, Math.floor((Date.now() - dt.getTime()) / 1000));
    if (secs < 60) return `${secs}s`;
    const mins = Math.floor(secs / 60);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d`;
    return dt.toLocaleDateString();
  }

  function formatPostText(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(/#([a-zA-Z0-9_]+)/g, '<span class="hashtag">#$1</span>');
  }

  function toast(msg, isError = false) {
    let wrap = document.querySelector('.toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'toast-wrap';
      document.body.appendChild(wrap);
    }
    const el = document.createElement('div');
    el.className = `toast${isError ? ' error' : ''}`;
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(url, {
      ...options,
      headers,
      body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function renderTopbar(onSearch = null) {
    const slot = document.getElementById('topbar-slot');
    if (!slot) return;
    slot.innerHTML = `
      <header class="topbar">
        <div class="topbar-inner">
          <a href="/index.html" class="brand">
            <span class="brand-icon">P</span>
            <span>PulseFeed</span>
          </a>
          <div class="search-wrap">
            <input type="search" id="global-search" placeholder="Search posts, people, or #tags..." />
          </div>
          <div class="topbar-actions">
            ${currentUser ? `
              <a href="/profile.html?handle=${encodeURIComponent(currentUser.username)}" class="btn btn-ghost">
                <span class="avatar avatar-sm" style="background:${escapeHtml(currentUser.avatarColor)}">${escapeHtml(initials(currentUser.displayName))}</span>
                <span>@${escapeHtml(currentUser.username)}</span>
              </a>
              <button type="button" class="btn btn-outline btn-sm" id="logout-btn">Log out</button>
            ` : `
              <a href="/login.html" class="btn btn-primary">Sign in</a>
            `}
          </div>
        </div>
      </header>
    `;

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
        setToken('');
        window.location.href = '/index.html';
      });
    }

    const searchInput = document.getElementById('global-search');
    if (searchInput && onSearch) {
      let timer;
      searchInput.addEventListener('input', (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => onSearch(e.target.value), 200);
      });
    } else if (searchInput) {
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && searchInput.value.trim()) {
          window.location.href = `/index.html?q=${encodeURIComponent(searchInput.value.trim())}`;
        }
      });
    }
  }

  function renderPostCard(post) {
    const canFollow = currentUser && currentUser.username !== post.author.username;
    return `
      <article class="card post-card" data-post-id="${post.id}">
        <div class="post-head">
          <a href="/profile.html?handle=${encodeURIComponent(post.author.username)}" class="post-author">
            <span class="avatar" style="background:${escapeHtml(post.author.avatarColor)}">${escapeHtml(initials(post.author.displayName))}</span>
            <div>
              <div class="author-name">${escapeHtml(post.author.displayName)}</div>
              <div class="author-meta">@${escapeHtml(post.author.username)} &bull; ${timeAgo(post.createdAt)}</div>
            </div>
          </a>
          <div style="display:flex;align-items:center;gap:6px;">
            ${canFollow ? `
              <button type="button" class="btn btn-sm ${post.author.isFollowing ? 'btn-following' : 'btn-outline'}" data-follow-user="${escapeHtml(post.author.username)}">
                ${post.author.isFollowing ? 'Following' : 'Follow'}
              </button>
            ` : ''}
            ${post.isOwner ? `
              <button type="button" class="btn btn-ghost btn-sm" data-delete-post="${post.id}" title="Delete post" style="color:#dc2626;">Delete</button>
            ` : ''}
          </div>
        </div>

        ${post.tag ? `<span class="tag-pill">${escapeHtml(post.tag)}</span>` : ''}

        ${post.bannerTheme ? `
          <div class="post-banner theme-${escapeHtml(post.bannerTheme)}">${formatPostText(post.content).replace(/class="hashtag"/g, 'style="text-decoration:underline;"')}</div>
        ` : `
          <div class="post-content">${formatPostText(post.content)}</div>
        `}

        <div class="post-actions">
          <button type="button" class="action-btn ${post.likedByMe ? 'liked' : ''}" data-like-post="${post.id}">
            <span>${post.likedByMe ? '&#9829;' : '&#9825;'}</span>
            <span class="like-count">${post.likesCount}</span>
          </button>
          <button type="button" class="action-btn" data-toggle-comments="${post.id}">
            <span>&#128172;</span>
            <span class="comment-count">${post.commentsCount}</span>
            <span>Comments</span>
          </button>
        </div>

        <div class="comments-box" id="comments-${post.id}" style="display:none;"></div>
      </article>
    `;
  }

  function wirePostEvents(container, onReload) {
    container.querySelectorAll('[data-like-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!currentUser) { window.location.href = '/login.html'; return; }
        const id = btn.dataset.likePost;
        try {
          const data = await api(`/api/posts/${id}/like`, { method: 'POST' });
          btn.classList.toggle('liked', data.liked);
          btn.querySelector('span:first-child').innerHTML = data.liked ? '&#9829;' : '&#9825;';
          btn.querySelector('.like-count').textContent = String(data.likesCount);
        } catch (err) {
          toast(err.message, true);
        }
      });
    });

    container.querySelectorAll('[data-follow-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.followUser;
        try {
          const data = await api(`/api/users/${encodeURIComponent(username)}/follow`, { method: 'POST' });
          toast(data.following ? `Following @${username}` : `Unfollowed @${username}`);
          if (onReload) await onReload();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });

    container.querySelectorAll('[data-delete-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this post?')) return;
        try {
          await api(`/api/posts/${btn.dataset.deletePost}`, { method: 'DELETE' });
          toast('Post deleted.');
          if (onReload) await onReload();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });

    container.querySelectorAll('[data-toggle-comments]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const postId = btn.dataset.toggleComments;
        const box = document.getElementById(`comments-${postId}`);
        if (!box) return;
        if (box.style.display === 'block') {
          box.style.display = 'none';
          return;
        }
        box.style.display = 'block';
        await loadComments(postId, box, btn.querySelector('.comment-count'));
      });
    });
  }

  async function loadComments(postId, box, countEl) {
    box.innerHTML = '<div style="font-size:0.84rem;color:var(--text-soft);">Loading comments...</div>';
    try {
      const data = await api(`/api/posts/${postId}/comments`);
      const comments = data.comments || [];
      box.innerHTML = `
        <div class="comments-list">
          ${comments.length ? comments.map((c) => `
            <div class="comment-item">
              <a href="/profile.html?handle=${encodeURIComponent(c.author.username)}" class="avatar avatar-sm" style="background:${escapeHtml(c.author.avatarColor)}">${escapeHtml(initials(c.author.displayName))}</a>
              <div class="comment-bubble">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:2px;">
                  <div><strong>${escapeHtml(c.author.displayName)}</strong> <span style="color:var(--text-soft);font-size:0.78rem;">@${escapeHtml(c.author.username)} &bull; ${timeAgo(c.createdAt)}</span></div>
                  ${c.isOwner ? `<button type="button" class="btn btn-ghost btn-sm" data-del-comment="${c.id}" style="color:#dc2626;padding:2px 6px;font-size:0.76rem;">Delete</button>` : ''}
                </div>
                <div>${escapeHtml(c.content)}</div>
              </div>
            </div>
          `).join('') : '<div style="font-size:0.84rem;color:var(--text-soft);padding:6px 0;">No comments yet. Start the conversation!</div>'}
        </div>
        ${currentUser ? `
          <form class="comment-form" data-comment-form="${postId}">
            <input type="text" placeholder="Write a comment..." required maxlength="280" />
            <button type="submit" class="btn btn-primary btn-sm">Reply</button>
          </form>
        ` : `<div style="font-size:0.84rem;margin-top:8px;"><a href="/login.html" style="color:var(--primary);font-weight:600;">Sign in</a> to leave a comment.</div>`}
      `;

      const form = box.querySelector('[data-comment-form]');
      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const input = form.querySelector('input');
          const content = input.value.trim();
          if (!content) return;
          try {
            const res = await api(`/api/posts/${postId}/comments`, { method: 'POST', body: { content } });
            if (countEl) countEl.textContent = String(res.commentsCount);
            await loadComments(postId, box, countEl);
          } catch (err) {
            toast(err.message, true);
          }
        });
      }

      box.querySelectorAll('[data-del-comment]').forEach((delBtn) => {
        delBtn.addEventListener('click', async () => {
          try {
            const res = await api(`/api/comments/${delBtn.dataset.delComment}`, { method: 'DELETE' });
            if (countEl) countEl.textContent = String(res.commentsCount);
            await loadComments(postId, box, countEl);
          } catch (err) {
            toast(err.message, true);
          }
        });
      });
    } catch (err) {
      box.innerHTML = `<div style="color:#dc2626;font-size:0.85rem;">${escapeHtml(err.message)}</div>`;
    }
  }

  async function init(onSearch = null) {
    try {
      const data = await api('/api/auth/me');
      currentUser = data.user || null;
    } catch {
      currentUser = null;
    }
    renderTopbar(onSearch);
    return currentUser;
  }

  return {
    init,
    api,
    escapeHtml,
    initials,
    timeAgo,
    toast,
    setToken,
    getUser: () => currentUser,
    setUser: (u) => { currentUser = u; },
    renderPostCard,
    wirePostEvents
  };
})();
