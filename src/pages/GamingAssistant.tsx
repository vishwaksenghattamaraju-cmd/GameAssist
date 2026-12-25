import React, { useRef, useState } from 'react';
import { Bot, Send, Sparkles, User, Wifi, WifiOff } from 'lucide-react';
import { WebHardwareForm } from '../components/WebHardwareForm';
import { useApp } from '../context/AppContext';
import { getApi, loadSavedWebSpec } from '../lib/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  mode?: 'local' | 'external';
  warning?: string;
}

const SUGGESTED_QUESTIONS = [
  'Can my PC run GTA V?',
  'Is my GPU performing normally?',
  'Why is my CPU usage so high?',
  'How much RAM is available?',
  'What hardware is limiting my gaming performance?',
  'What settings should I lower for better FPS?',
  'Which games are suitable for my PC?',
];

function renderSimpleMarkdown(text: string): React.ReactNode {
  const blocks = text.split(/```[\s\S]*?```/g);
  const codeMatches = text.match(/```[\s\S]*?```/g) || [];
  const elements: React.ReactNode[] = [];

  blocks.forEach((blk, idx) => {
    blk.split('\n').forEach((line, lIdx) => {
      if (!line.trim()) {
        elements.push(<div key={`sp-${idx}-${lIdx}`} className="h-1.5" />);
        return;
      }
      // Inline bold & code
      const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g).map((part, pIdx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={pIdx} className="text-white font-semibold">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code key={pIdx} className="px-1.5 py-0.5 rounded bg-obsidian-950 text-accent-soft font-mono text-[11px]">
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith('*') && part.endsWith('*')) {
          return <em key={pIdx} className="text-slate-300 italic">{part.slice(1, -1)}</em>;
        }
        return <React.Fragment key={pIdx}>{part}</React.Fragment>;
      });
      elements.push(
        <p key={`ln-${idx}-${lIdx}`} className="text-xs leading-relaxed text-slate-200">
          {parts}
        </p>
      );
    });
    if (codeMatches[idx]) {
      const code = codeMatches[idx].replace(/^```\w*\n?/, '').replace(/```$/, '');
      elements.push(
        <pre
          key={`code-${idx}`}
          className="my-2 p-3 rounded-xl bg-obsidian-950 border border-obsidian-700/70 font-mono text-[11px] text-slate-200 overflow-x-auto whitespace-pre-wrap"
        >
          {code}
        </pre>
      );
    }
  });

  return elements;
}

export const GamingAssistant: React.FC = () => {
  const { settings, setPage, isDesktop, webSpec, saveWebHardwareSpec, clearWebHardwareSpec, webAiConfigured } = useApp();
  const [showSpecForm, setShowSpecForm] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      mode: 'local',
      text: "Hello! I'm **GameAssist**, your built-in gaming assistant. I read your live hardware specifications, current CPU/GPU/RAM telemetry, running processes, and game requirements database to answer questions.\n\nEverything works **100% offline**—or you can optionally enable an external AI API in **Settings**.",
    },
  ]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const inFlightRef = useRef(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  async function sendQuestion(text: string) {
    const q = text.trim();
    if (!q || thinking || inFlightRef.current) return;
    inFlightRef.current = true;
    setInput('');
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }]);
    setThinking(true);
    setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);

    try {
      const hardwareToSend = isDesktop ? undefined : (webSpec ?? loadSavedWebSpec());
      const res = await getApi().askAssistant(q, hardwareToSend);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          mode: res.mode,
          warning: res.warning,
        },
      ]);
    } catch (err) {
      const prefix = isDesktop
        ? 'Sorry, I encountered an error while querying system telemetry:'
        : 'Sorry, I encountered an error contacting the GameAssist API:';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          mode: 'local',
          text: `${prefix} ${err instanceof Error ? err.message : String(err)}`,
        },
      ]);
    } finally {
      inFlightRef.current = false;
      setThinking(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-116px)] gap-4 animate-fade-in-up">
      {/* Mode Banner */}
      <div className="ga-card py-2.5 px-4 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {!isDesktop ? (
            webAiConfigured ? (
              <>
                <Wifi className="w-4 h-4 text-sky-400" />
                <span className="text-slate-200">
                  Mode: <strong className="text-sky-300">Cloud AI via GameAssist API</strong> · Keys stay securely on the server
                </span>
              </>
            ) : (
              <>
                <WifiOff className="w-4 h-4 text-emerald-400" />
                <span className="text-slate-200">
                  Mode: <strong className="text-emerald-300">Rule-Based Web Assistant</strong> · Uses your entered specs (set server AI key on Render for LLM chat)
                </span>
              </>
            )
          ) : settings.externalAI.enabled && settings.externalAI.apiKey ? (
            <>
              <Wifi className="w-4 h-4 text-sky-400" />
              <span className="text-slate-200">
                Mode: <strong className="text-sky-300">External AI ({settings.externalAI.model})</strong> · Requires internet & API key
              </span>
            </>
          ) : (
            <>
              <WifiOff className="w-4 h-4 text-emerald-400" />
              <span className="text-slate-200">
                Mode: <strong className="text-emerald-300">Local Offline Analyzer</strong> · Uses live system telemetry (no API key required)
              </span>
            </>
          )}
          {!isDesktop && (
            <button
              onClick={() => setShowSpecForm((v) => !v)}
              className={`ml-1 text-[11px] px-2 py-0.5 rounded-lg border transition ${
                webSpec
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20'
              }`}
            >
              {webSpec
                ? `Specs: ${webSpec.cpu} / ${webSpec.gpu}`
                : showSpecForm
                ? 'Hide PC Specs Form'
                : 'No PC specs saved — Add specs'}
            </button>
          )}
        </div>
        <button onClick={() => setPage('settings')} className="text-xs text-accent-soft hover:underline">
          Configure AI Provider
        </button>
      </div>

      {/* Inline manual hardware specification fallback (Web Mode only) */}
      {!isDesktop && showSpecForm && (
        <div className="shrink-0">
          <WebHardwareForm
            initial={webSpec}
            onSave={(spec) => {
              saveWebHardwareSpec(spec);
              setShowSpecForm(false);
            }}
            onClear={() => {
              clearWebHardwareSpec();
              setShowSpecForm(false);
            }}
            compact
          />
        </div>
      )}

      {/* Chat Transcript */}
      <div className="ga-card flex-1 overflow-y-auto space-y-4 p-5">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            {m.role === 'assistant' && (
              <div className="w-8 h-8 rounded-xl bg-accent/15 border border-accent/35 flex items-center justify-center shrink-0 mt-0.5">
                <Bot className="w-4 h-4 text-accent-soft" />
              </div>
            )}
            <div
              className={`max-w-[82%] rounded-2xl px-4 py-3 border space-y-1 ${
                m.role === 'user'
                  ? 'bg-accent/15 border-accent/35 text-slate-100'
                  : 'bg-obsidian-900/90 border-obsidian-700/70'
              }`}
            >
              {m.warning && (
                <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1 mb-2">
                  {m.warning}
                </p>
              )}
              {m.role === 'user' ? (
                <p className="text-xs text-white leading-relaxed">{m.text}</p>
              ) : (
                renderSimpleMarkdown(m.text)
              )}
            </div>
            {m.role === 'user' && (
              <div className="w-8 h-8 rounded-xl bg-obsidian-750 border border-obsidian-600 flex items-center justify-center shrink-0 mt-0.5">
                <User className="w-4 h-4 text-slate-300" />
              </div>
            )}
          </div>
        ))}
        {thinking && (
          <div className="flex items-center gap-2 text-xs text-slate-400 pl-11">
            <Sparkles className="w-3.5 h-3.5 text-accent-soft animate-spin" />
            Reading live PC telemetry and analyzing...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-1.5 shrink-0">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            onClick={() => sendQuestion(q)}
            disabled={thinking}
            className="text-[11px] px-3 py-1.5 rounded-xl bg-obsidian-850 border border-obsidian-700/80 text-slate-300 hover:border-accent/45 hover:text-accent-soft transition disabled:opacity-40"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(input);
        }}
        className="flex gap-2.5 shrink-0"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about your hardware, FPS tips, RAM, CPU usage, or a specific game..."
          className="ga-input py-3"
        />
        <button type="submit" disabled={!input.trim() || thinking} className="ga-btn-primary px-5">
          <Send className="w-4 h-4" />
          Send
        </button>
      </form>
    </div>
  );
};
