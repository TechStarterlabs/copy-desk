'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { brandsApi, chatApi, chatsChanged } from '@/lib/api.js';
import { asset } from '@/lib/base.js';
import { fullDate } from '@/lib/format.js';
import Markdown from '@/lib/markdown.jsx';
import { Avatar, Banner, buttonClass, EmptyState, Loading, Select, useToast } from '@/components/ui';
import { StatusPill } from '@/components/brands/BrandCard.jsx';
import { useUser } from '@/components/layout/Root.jsx';
import { useMemberBrand } from '@/components/member/MemberBrand.jsx';
import { useChatBrand } from '@/components/chat/ChatBrand.jsx';

const SUGGESTIONS = [
  'Write 5 Instagram captions for this brand',
  'Draft a hero headline and subline for the website',
  'Give me 10 tagline options with a one-line rationale each',
  'Summarise the brief in 3 bullet points',
];
const STAGE_LABEL = { generate: 'Writing a reply…', refine: 'Polishing it with the output rules…' };
const MAX = 8000;

const Ico = {
  stop: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
    </svg>
  ),
  send: (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
      <path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  copy: (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden>
      <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};

const nearBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
const toBottom = (smooth) => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const showToast = useToast();
  return (
    <button
      className="mini-btn chat-action"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          showToast('Couldn’t copy. Select the text and copy it instead.', 'error');
        }
      }}
    >
      {copied ? Ico.check : Ico.copy}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function AssistantMessage({ m, admin }) {
  const [showDraft, setShowDraft] = useState(false);
  return (
    <div className="msg msg-ai">
      <span className="msg-avatar logo-tile" aria-hidden>
        <img src={asset('/brand/tsl-mark.png')} alt="" />
      </span>
      <div className="msg-body">
        <Markdown text={m.content} />
        {m.stopped && <p className="msg-note">You stopped this reply here.</p>}
        {m.truncated && <p className="msg-note">This reply hit the length limit and may be cut off. Ask it to continue.</p>}
        {m.refineFailed && <p className="msg-note">The output rules couldn’t be applied this time ({m.refineFailed}), so this is the unedited draft.</p>}
        <div className="msg-actions">
          <CopyButton text={m.content} />
          {admin && m.draft && (
            <button className="mini-btn chat-action" onClick={() => setShowDraft((s) => !s)} aria-expanded={showDraft}>
              {showDraft ? 'Hide draft' : 'View draft'}
            </button>
          )}
          {m.createdAt && (
            <span className="muted small" title={fullDate(m.createdAt)}>
              {new Date(m.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
            </span>
          )}
        </div>
        {showDraft && (
          <div className="msg-draft">
            <div className="msg-draft-title">Draft before the output rules (admins only)</div>
            <Markdown text={m.draft} />
          </div>
        )}
      </div>
    </div>
  );
}

function UserMessage({ m, user }) {
  return (
    <div className="msg msg-user">
      <div className="msg-bubble">{m.content}</div>
      <Avatar user={user} size={32} />
    </div>
  );
}

/**
 * A brand-scoped chat. chatId = an existing chat; without it this is a new chat, created on the first message.
 * Admins pick the brand (initialBrandId preselects one, e.g. from the brand page). Members always chat in the brand
 * picked in the top bar (`brand`); opening a chat of another of their brands switches the top bar to it.
 */
// The person who held the conversation, shown under the chat title (admins see this on every chat).
function ChatOwner({ owner, you }) {
  return (
    <span className="chat-owner" title={owner.email}>
      <Avatar user={owner} size={20} />
      <span className="chat-owner-name">{you ? 'You' : owner.name}</span>
      {!you && owner.designation && <span className="chat-owner-role">{owner.designation}</span>}
    </span>
  );
}

export default function ChatView({ chatId, initialBrandId, brand: fixedBrand = null }) {
  const user = useUser();
  const member = useMemberBrand();
  const chatBrand = useChatBrand();
  const admin = user.effectiveRole === 'admin';
  const showToast = useToast();
  const [chat, setChat] = useState(null); // { id, title, brand, messages }
  const [state, setState] = useState(chatId ? 'loading' : 'new'); // loading | ready | new | missing | error
  const [loadError, setLoadError] = useState(null);
  const [brands, setBrands] = useState(fixedBrand ? [fixedBrand] : null);
  const [brandId, setBrandId] = useState(fixedBrand ? String(fixedBrand.id) : initialBrandId ? String(initialBrandId) : '');
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(null); // { content, stage, text }
  const [error, setError] = useState(null);
  const inputRef = useRef(null);
  const stick = useRef(true);

  // Load the chat, or the brands to choose from for a new one.
  useEffect(() => {
    let live = true;
    if (chatId) {
      chatApi
        .get(chatId)
        .then(({ chat: c }) => {
          if (!live) return;
          setChat(c);
          setState('ready');
          if (member && member.brand?.id !== c.brand.id) member.setBrandId(c.brand.id); // keep the whole app on this chat's brand
        })
        .catch((e) => {
          if (!live) return;
          if (e.status === 404) setState('missing');
          else {
            setLoadError(e.message);
            setState('error');
          }
        });
    } else if (fixedBrand) {
      setBrands([fixedBrand]);
      setBrandId(String(fixedBrand.id));
    } else {
      brandsApi
        .list('active')
        .then(async ({ brands: list }) => {
          let all = list;
          // An admin may start a chat from a closed brand's page.
          if (initialBrandId && !list.some((b) => String(b.id) === String(initialBrandId))) {
            const extra = await brandsApi.get(initialBrandId).then((r) => r.brand).catch(() => null);
            if (extra) all = [extra, ...list];
          }
          if (!live) return;
          setBrands(all);
          setBrandId((cur) => (cur && all.some((b) => String(b.id) === cur) ? cur : all.length === 1 ? String(all[0].id) : ''));
        })
        .catch((e) => live && setLoadError(e.message));
    }
    return () => {
      live = false;
    };
  }, [chatId, initialBrandId, user.effectiveRole, fixedBrand]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the newest text in view while a reply streams, unless the person scrolled up to read.
  useEffect(() => {
    const onScroll = () => (stick.current = nearBottom());
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    if (pending && stick.current) toBottom(false);
  }, [pending]);
  // Opening an existing chat: start at the newest message.
  const loadedId = state === 'ready' && chatId ? chat?.id : null;
  useLayoutEffect(() => {
    if (loadedId) toBottom(false);
  }, [loadedId]);

  // Grow the composer with its text (up to a limit).
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [input]);

  const sendMessage = useCallback(
    async (raw) => {
      const content = raw.trim();
      if (!content || pending) return;
      if (content.length > MAX) return setError({ message: `Keep a message under ${MAX.toLocaleString('en')} characters.` });
      setError(null);
      let current = chat;
      try {
        if (!current) {
          if (!brandId) return setError({ message: 'Pick the brand this chat is about first.' });
          const { chat: c } = await chatApi.create(brandId);
          current = c;
          setChat(c);
          setState('ready');
          window.history.replaceState(null, '', asset(`/chats/${c.id}`));
        }
        setInput('');
        stick.current = true;
        setPending({ content, stage: 'generate', text: '' });
        const done = await chatApi.send(current.id, content, (e) => {
          if (e.type === 'stage') setPending((p) => p && { ...p, stage: e.stage });
          else if (e.type === 'delta') setPending((p) => p && { ...p, text: p.text + e.text });
          else if (e.type === 'reset') setPending((p) => p && { ...p, text: '' });
        });
        if (done.type === 'stopped') {
          // Stopped before anything was written: nothing was saved, so the message goes back in the box.
          setPending(null);
          setInput((cur) => cur || content);
          return;
        }
        setChat((c) => ({ ...c, title: c.title || done.title, messages: [...c.messages, done.userMessage, done.message] }));
        setPending(null);
        chatsChanged();
      } catch (e) {
        setPending(null);
        setError({ message: e.message, retry: content });
        setInput((cur) => cur || content); // nothing typed is lost
        if (e.status === 404) showToast(e.message, 'error');
      } finally {
        requestAnimationFrame(() => inputRef.current?.focus());
      }
    },
    [chat, brandId, pending, showToast],
  );

  // Stop the reply being written: what was already shown is kept (marked as stopped).
  const [stopping, setStopping] = useState(false);
  const stopReply = useCallback(async () => {
    if (!chat || !pending || stopping) return;
    setStopping(true);
    try {
      await chatApi.stop(chat.id);
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setStopping(false);
    }
  }, [chat, pending, stopping, showToast]);

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && pending) {
      e.preventDefault();
      return stopReply();
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  // Admins: tell the sidebar which brand this screen is on, so it lists the team's conversations about it.
  const scope = chat?.brand || brands?.find((b) => String(b.id) === brandId) || null;
  const setChatBrand = chatBrand?.setBrand;
  useEffect(() => {
    if (!admin || !setChatBrand || state === 'loading') return;
    setChatBrand(scope ? { id: scope.id, name: scope.name } : null);
  }, [admin, setChatBrand, state, scope?.id, scope?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  if (state === 'loading') return <Loading />;
  if (state === 'missing')
    return (
      <EmptyState title="Chat not found" action={<Link className={buttonClass({ variant: 'primary' })} href="/chats">Start a new chat</Link>}>
        It may have been deleted, or its brand is closed or no longer assigned to you.
      </EmptyState>
    );
  if (state === 'error') return <Banner tone="error">Couldn’t load this chat: {loadError}</Banner>;

  const isNew = !chat;
  const brand = chat?.brand || brands?.find((b) => String(b.id) === brandId);
  const messages = chat?.messages || [];
  const empty = !messages.length && !pending;

  if (isNew && brands && brands.length === 0)
    return (
      <EmptyState title="No brands to chat about yet" action={admin ? <Link className={buttonClass({ variant: 'primary' })} href="/brands">Go to Brands</Link> : null}>
        {admin ? 'Create a brand first: every chat is about one brand.' : 'Every chat is about one of your brands. When a copy supervisor assigns you a brand, you can chat about it here.'}
      </EmptyState>
    );

  return (
    <div className="chat">
      <header className="chat-head">
        {isNew && fixedBrand ? (
          <div className="chat-title">
            <h1>New chat</h1>
          </div>
        ) : isNew ? (
          <div className="chat-brand-pick">
            <span className="field-label" id="chat-brand-label">
              Brand
            </span>
            <Select
              value={brandId}
              onChange={(v) => setBrandId(String(v))}
              disabled={!brands}
              ariaLabel="Brand this chat is about"
              placeholder={brands ? 'Choose a brand…' : 'Loading brands…'}
              options={(brands || []).map((b) => ({
                value: String(b.id),
                label: b.name,
                sub: b.client || undefined,
                leading: (
                  <span className="brand-initial sm" aria-hidden>
                    {b.name.charAt(0).toUpperCase()}
                  </span>
                ),
                badge: b.status !== 'active' ? <StatusPill status={b.status} /> : undefined,
              }))}
            />
          </div>
        ) : (
          <div className="chat-title">
            {member ? null : (
              <Link href={`/brands/${chat.brand.id}`} className="chat-brand-chip" title="Open the brand">
                <span className="brand-initial sm" aria-hidden>
                  {chat.brand.name.charAt(0).toUpperCase()}
                </span>
                {chat.brand.name}
              </Link>
            )}
            {chat.brand.status !== 'active' && <StatusPill status={chat.brand.status} />}
            <div className="chat-title-stack">
              <h1>{chat.title || 'New chat'}</h1>
              {admin && <ChatOwner owner={chat.owner || user} you={!chat.readOnly} />}
            </div>
          </div>
        )}
        {!isNew && (
          <Link className={buttonClass({ size: 'sm' })} href={member ? '/chats' : `/chats?brand=${chat.brand.id}`}>
            New chat{member ? '' : ` about ${chat.brand.name}`}
          </Link>
        )}
      </header>

      {loadError && <Banner tone="error">Couldn’t load your brands: {loadError}</Banner>}

      <div className="chat-thread" aria-live="polite">
        {empty && (
          <div className="chat-welcome">
            <span className="logo-tile empty-mark" aria-hidden>
              <img src={asset('/brand/tsl-mark.png')} alt="" />
            </span>
            <h2>{brand ? `What are we writing for ${brand.name}?` : 'Which brand are we writing for?'}</h2>
            <p className="muted">{brand ? member ? 'The AI knows this brand’s brief, guidelines and latest audit. Ask for copy, ideas or edits.' : 'The AI knows this brand’s brief and guidelines. Ask for copy, ideas or edits.' : 'Pick a brand above. The AI reads its brief and guidelines before every reply.'}</p>
            {brand && (
              <div className="chat-suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="mini-btn suggestion" onClick={() => sendMessage(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {messages.map((m) => (m.role === 'user' ? <UserMessage key={m.id} m={m} user={chat.owner || user} /> : <AssistantMessage key={m.id} m={m} admin={admin} />))}
        {pending && (
          <>
            <UserMessage m={{ content: pending.content }} user={user} />
            <div className="msg msg-ai is-pending">
              <span className="msg-avatar logo-tile" aria-hidden>
                <img src={asset('/brand/tsl-mark-anim.gif')} alt="" />
              </span>
              <div className="msg-body">
                {pending.text ? (
                  <Markdown text={pending.text} />
                ) : (
                  <p className="msg-stage">
                    <span className="typing" aria-hidden>
                      <i />
                      <i />
                      <i />
                    </span>
                    {STAGE_LABEL[pending.stage]}
                  </p>
                )}
                {pending.text && pending.stage === 'refine' && <p className="msg-stage small">{STAGE_LABEL.refine}</p>}
              </div>
            </div>
          </>
        )}
        {error && (
          <Banner tone="error" className="chat-error" role="alert">
            <span className="grow">{error.message}</span>
            {error.retry && (
              <button className="mini-btn" onClick={() => sendMessage(error.retry)}>
                Try again
              </button>
            )}
          </Banner>
        )}
      </div>

      {chat?.readOnly ? (
        <p className="chat-readonly muted">
          You’re reading {chat.owner.name.split(' ')[0]}’s conversation (admins only). Only {chat.owner.name.split(' ')[0]} can continue it.
        </p>
      ) : (
      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
      >
        <div className={`chat-field ${input.length > MAX ? 'has-error' : ''}`}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            placeholder={brand ? `Message about ${brand.name}…` : 'Pick a brand, then type your message…'}
            aria-label="Message"
            disabled={isNew && !brandId}
            autoFocus
          />
          {pending ? (
            <button className="composer-send composer-stop" type="button" onClick={stopReply} disabled={stopping || !chat} aria-label="Stop the reply" title="Stop (Esc)">
              {Ico.stop}
            </button>
          ) : (
            <button className="composer-send" type="submit" disabled={!input.trim() || (isNew && !brandId)} aria-label="Send" title="Send (Enter)">
              {Ico.send}
            </button>
          )}
        </div>
        <p className="chat-hint muted small">
          {pending ? 'Esc to stop the reply' : 'Enter to send · Shift+Enter for a new line'}
          {input.length > MAX * 0.8 && (
            <span className={input.length > MAX ? 'danger-text' : ''}>
              {' '}
              · {input.length.toLocaleString('en')} / {MAX.toLocaleString('en')}
            </span>
          )}
        </p>
      </form>
      )}
    </div>
  );
}
