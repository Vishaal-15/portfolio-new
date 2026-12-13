import { useLayoutEffect } from 'react';

const targets = 'h2.reveal-heading, h3, h4, p, article, .contact-card, .pillar-card, .skills-matrix-card, .research-domain-card, .project-highlight-chip, .bullet-row, .matrix-skill-item, .section-subtext';

export function PortfolioMotion() {
  useLayoutEffect(() => {
    const main = document.querySelector('main');
    if (!main) return;
    let destination: HTMLElement | null = null;
    let arrivalTimer: number | undefined;

    function show(el: HTMLElement, index = 0) {
      const delay = el.closest('#about') ? Math.min(index, 2) * 28 : Math.min(index, 4) * 42;
      el.style.setProperty('--entry-delay', delay + 'ms');
      el.dataset.entry = 'visible';
    }

    function hide(el: HTMLElement, from: 'top' | 'bottom') {
      el.style.setProperty('--entry-delay', '0ms');
      el.dataset.from = from;
      el.dataset.entry = 'waiting';
    }

    const observer = new IntersectionObserver(entries => {
      let index = 0;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        if (entry.isIntersecting) {
          if (!destination?.contains(el) || el.dataset.entry !== 'visible') {
            show(el, index++);
          }
        } else {
          // Re-arm when completely offscreen so scrolling back in reverse animates smoothly too.
          const from = entry.boundingClientRect.top < 0 ? 'top' : 'bottom';
          hide(el, from);
        }
      }
    }, { rootMargin: '48px 0px -3% 0px' });

    function register(el: HTMLElement) {
      if (el.closest('#home') || el.hasAttribute('data-entry')) return;
      el.querySelectorAll<HTMLElement>('.reveal-word').forEach((word, index) =>
        word.style.setProperty('--word-delay', index * 65 + 'ms'));
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.97 && rect.bottom > -48) {
        show(el, 0);
      } else {
        hide(el, rect.top < 0 ? 'top' : 'bottom');
      }
      observer.observe(el);
    }

    main.querySelectorAll<HTMLElement>(targets).forEach(register);

    const changes = new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (node instanceof HTMLElement) {
            for (const el of [node, ...node.querySelectorAll<HTMLElement>('[data-entry]')]) {
              observer.unobserve(el);
              delete el.dataset.entry;
              delete el.dataset.from;
            }
          }
        }
        for (const node of record.addedNodes) {
          if (node instanceof HTMLElement) {
            if (node.matches(targets)) register(node);
            node.querySelectorAll<HTMLElement>(targets).forEach(register);
          }
        }
      }
    });
    changes.observe(main, { childList: true, subtree: true });

    function syncWaitingDirections() {
      main!.querySelectorAll<HTMLElement>('[data-entry="waiting"]').forEach(el => {
        const rect = el.getBoundingClientRect();
        el.dataset.from = rect.bottom < 0 ? 'top' : 'bottom';
      });
    }

    function arrive() {
      if (destination) {
        let index = 0;
        destination.querySelectorAll<HTMLElement>('[data-entry="waiting"]').forEach(el => {
          const rect = el.getBoundingClientRect();
          if (rect.top < window.innerHeight * 1.04 && rect.bottom > -48) {
            show(el, index++);
          }
        });
        destination = null;
        clearTimeout(arrivalTimer);
      }
      syncWaitingDirections();
    }

    function awaitArrival() {
      if (!destination) return;
      clearTimeout(arrivalTimer);
      arrivalTimer = window.setTimeout(arrive, 180);
    }

    function navigate(event: MouseEvent) {
      if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const anchor = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href^="#"]');
      if (!anchor) return;
      arrive();
      const section = document.getElementById(anchor.hash.slice(1));
      if (!section?.matches('main > section:not(#home)')) return;
      destination = section;
      awaitArrival();
    }

    document.addEventListener('click', navigate, true);
    document.addEventListener('scroll', awaitArrival, { passive: true });
    document.addEventListener('scrollend', arrive, { passive: true });

    return () => {
      clearTimeout(arrivalTimer);
      observer.disconnect();
      changes.disconnect();
      document.removeEventListener('click', navigate, true);
      document.removeEventListener('scroll', awaitArrival);
      document.removeEventListener('scrollend', arrive);
      main.querySelectorAll<HTMLElement>('[data-entry]').forEach(el => {
        delete el.dataset.entry;
        delete el.dataset.from;
      });
    };
  }, []);
  return null;
}
