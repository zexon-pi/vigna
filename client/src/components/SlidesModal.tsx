import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, FileText, Maximize2, Plus, Presentation, Trash2, X } from 'lucide-react';
import type { Workflow } from '@automate/shared';

type Slide = {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  accent: string;
};

type SlidesModalProps = {
  workflow: Workflow;
  onClose: () => void;
};

function buildSlides(workflow: Workflow): Slide[] {
  const nodes = workflow.nodes ?? [];
  const steps = nodes.map((node) => node.data.label).filter(Boolean);
  const stepSummary = steps.length > 0 ? steps.slice(0, 8).join('  →  ') : 'Add steps to your workflow';
  return [
    { id: 'overview', eyebrow: 'VIGNA / WORKFLOW BRIEF', title: workflow.name || 'Untitled workflow', body: workflow.description || 'A clear, visual overview of how this automation runs from trigger to outcome.', accent: '#8b5cf6' },
    { id: 'flow', eyebrow: '01 / THE FLOW', title: 'From trigger to outcome', body: stepSummary, accent: '#06b6d4' },
    { id: 'why', eyebrow: '02 / WHY IT MATTERS', title: 'Make the work repeatable', body: `${nodes.length} connected step${nodes.length === 1 ? '' : 's'} turn a manual process into an observable, reusable system.`, accent: '#22c55e' },
    { id: 'next', eyebrow: '03 / NEXT MOVE', title: 'Ready to run', body: workflow.active ? 'This workflow is active and ready to handle incoming events.' : 'Review the steps, connect any missing integrations, then execute when ready.', accent: '#f97316' },
  ];
}

export function SlidesModal({ workflow, onClose }: SlidesModalProps) {
  const [slides, setSlides] = useState<Slide[]>(() => buildSlides(workflow));
  const [activeIndex, setActiveIndex] = useState(0);
  const [presenting, setPresenting] = useState(false);
  const active = slides[activeIndex];

  const workflowSteps = useMemo(() => workflow.nodes.map((node) => node.data.label).filter(Boolean), [workflow.nodes]);

  const updateActive = (field: keyof Slide, value: string) => {
    setSlides((current) => current.map((slide, index) => index === activeIndex ? { ...slide, [field]: value } : slide));
  };

  const addSlide = () => {
    const slide: Slide = { id: `custom-${Date.now()}`, eyebrow: '04 / CUSTOM SLIDE', title: 'New talking point', body: 'Add context for your team here.', accent: '#ec4899' };
    setSlides((current) => [...current, slide]);
    setActiveIndex(slides.length);
  };

  const removeSlide = () => {
    if (slides.length <= 1) return;
    setSlides((current) => current.filter((_, index) => index !== activeIndex));
    setActiveIndex((index) => Math.max(0, Math.min(index, slides.length - 2)));
  };

  const move = (direction: -1 | 1) => {
    const target = activeIndex + direction;
    if (target < 0 || target >= slides.length) return;
    setSlides((current) => {
      const next = [...current];
      [next[activeIndex], next[target]] = [next[target], next[activeIndex]];
      return next;
    });
    setActiveIndex(target);
  };

  const download = () => {
    const text = slides.map((slide, index) => `SLIDE ${index + 1}\n${slide.eyebrow}\n${slide.title}\n${slide.body}`).join('\n\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${workflow.name || 'workflow'}-slides.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const deck = (
    <div className="slides-modal" role="dialog" aria-modal="true" aria-label="Slides workspace">
      <div className="slides-modal__backdrop" onClick={onClose} />
      <section className="slides-modal__window">
        <header className="slides-modal__header">
          <div className="slides-modal__heading"><Presentation size={18} /><div><strong>Slides</strong><span>{workflow.name} · {slides.length} slides</span></div></div>
          <div className="slides-modal__actions"><button type="button" className="slides-icon-btn" onClick={download} title="Download slide outline"><Download size={15} /></button><button type="button" className="slides-icon-btn" onClick={onClose} title="Close"><X size={17} /></button></div>
        </header>
        <div className="slides-modal__body">
          <aside className="slides-thumbs">
            <div className="slides-thumbs__label">DECK OUTLINE</div>
            {slides.map((slide, index) => <button type="button" key={slide.id} className={`slides-thumb ${index === activeIndex ? 'slides-thumb--active' : ''}`} onClick={() => setActiveIndex(index)}><span>{String(index + 1).padStart(2, '0')}</span><div><strong>{slide.title}</strong><small>{slide.eyebrow}</small></div></button>)}
            <button type="button" className="slides-add" onClick={addSlide}><Plus size={14} /> Add slide</button>
          </aside>
          <main className="slides-editor">
            <div className="slides-canvas" style={{ '--slide-accent': active.accent } as React.CSSProperties}>
              <div className="slides-canvas__glow" />
              <div className="slides-canvas__content"><div className="slides-eyebrow">{active.eyebrow}</div><h1>{active.title}</h1><p>{active.body}</p><div className="slides-canvas__footer"><span>VIGNA / {workflow.name}</span><span>{String(activeIndex + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}</span></div></div>
            </div>
            <div className="slides-controls"><button type="button" className="slides-icon-btn" onClick={() => move(-1)} disabled={activeIndex === 0} title="Move slide left"><ChevronLeft size={16} /></button><button type="button" className="slides-icon-btn" onClick={() => move(1)} disabled={activeIndex === slides.length - 1} title="Move slide right"><ChevronRight size={16} /></button><span className="slides-controls__spacer" /><button type="button" className="slides-secondary" onClick={removeSlide} disabled={slides.length <= 1}><Trash2 size={14} /> Delete</button><button type="button" className="slides-present" onClick={() => setPresenting(true)}><Maximize2 size={14} /> Present</button></div>
          </main>
          <aside className="slides-inspector"><div className="slides-thumbs__label">EDIT SLIDE</div><label>Eyebrow<input value={active.eyebrow} onChange={(event) => updateActive('eyebrow', event.target.value)} /></label><label>Title<input value={active.title} onChange={(event) => updateActive('title', event.target.value)} /></label><label>Body<textarea rows={6} value={active.body} onChange={(event) => updateActive('body', event.target.value)} /></label><div className="slides-inspector__note"><FileText size={14} /><span>{workflowSteps.length} workflow steps available for this deck</span></div></aside>
        </div>
      </section>
    </div>
  );

  if (!presenting) return deck;
  return <div className="slides-presenter" style={{ '--slide-accent': active.accent } as React.CSSProperties} onClick={() => setPresenting(false)}><div className="slides-presenter__inner"><div className="slides-eyebrow">{active.eyebrow}</div><h1>{active.title}</h1><p>{active.body}</p><div className="slides-presenter__footer"><span>VIGNA / {workflow.name}</span><span>{activeIndex + 1} / {slides.length} · Click to exit</span></div></div><div className="slides-presenter__nav"><button type="button" className="slides-icon-btn" onClick={(event) => { event.stopPropagation(); setActiveIndex((index) => Math.max(0, index - 1)); }}><ChevronLeft size={18} /></button><button type="button" className="slides-icon-btn" onClick={(event) => { event.stopPropagation(); setActiveIndex((index) => Math.min(slides.length - 1, index + 1)); }}><ChevronRight size={18} /></button></div></div>;
}
