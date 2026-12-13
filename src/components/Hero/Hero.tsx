import { useRef, type RefObject } from 'react';
import { motion, useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react';
import { ArrowDown, ArrowUpRight, Download, Github, Linkedin, MapPin } from 'lucide-react';
import { PORTFOLIO_DATA as profile } from '../../config/portfolioData';
import './Hero.css';

const ease = [0.16, 1, 0.3, 1] as const;

function Portrait({ reduced }: { reduced: boolean }) {
  const lightRef = useRef<HTMLDivElement>(null);

  function illuminate(event: React.PointerEvent<HTMLImageElement>) {
    if (event.pointerType === 'touch' || !lightRef.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    lightRef.current.style.setProperty('--light-x', `${event.clientX - bounds.left}px`);
    lightRef.current.style.setProperty('--light-y', `${event.clientY - bounds.top}px`);
    lightRef.current.hidden = false;
  }

  function extinguish() {
    if (lightRef.current) lightRef.current.hidden = true;
  }

  return (
    <motion.figure
      className="hero-portrait"
      initial={reduced ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.85, ease }}
    >
      <div className="hero-portrait-frame">
        <img
          src="/assets/portrait.jpg"
          draggable={false}
          width="768"
          height="1024"
          fetchPriority="high"
          alt="Vishaal A K in a navy jacket and white shirt"
          onPointerEnter={illuminate}
          onPointerMove={illuminate}
          onPointerLeave={extinguish}
          onPointerCancel={extinguish}
        />
        <div
          ref={lightRef}
          className="portrait-light"
          aria-hidden="true"
          hidden
        />
      </div>
    </motion.figure>
  );
}

export function Hero({
  heroRef,
  exitProgress,
}: {
  heroRef: RefObject<HTMLElement>;
  exitProgress: MotionValue<number>;
}) {
  const smoothExit = useSpring(exitProgress, { stiffness: 120, damping: 24, mass: 0.5 });
  const copyOpacity = useTransform(smoothExit, [0.04, 0.28, 0.58], [1, 0.48, 0.12]);
  const reduced = Boolean(useReducedMotion());
  const entrance = {
    hidden: { opacity: 0, y: 14 },
    visible: { opacity: 1, y: 0, transition: { duration: reduced ? 0 : 0.65, ease } },
  };

  return (
    <section ref={heroRef} id="home" className="opening" aria-labelledby="intro-title">
      <div className="opening-shell">
        <motion.div className="opening-grid" style={{ opacity: reduced ? 1 : copyOpacity }}>
          <motion.div
            className="intro"
            initial={reduced ? false : 'hidden'}
            animate="visible"
            variants={{ visible: { transition: { staggerChildren: reduced ? 0 : 0.07 } } }}
          >
            <motion.h1 id="intro-title" variants={entrance}>{profile.name}</motion.h1>
            <motion.h2 variants={entrance}>
              Cybersecurity researcher<br /><em>&amp; software developer.</em>
            </motion.h2>
            <motion.p variants={entrance}>
              I build real-time threat detection platforms, secure event pipelines, applied cryptographic solutions and machine learning models.
            </motion.p>
            <motion.div className="intro-actions" variants={entrance}>
              <a className="solid-action" href="#projects">Explore projects <ArrowUpRight size={18} /></a>
              <a className="resume-action" href={profile.resumePath} target="_blank" rel="noreferrer">Resume <Download size={16} /></a>
            </motion.div>
          </motion.div>
          <Portrait reduced={reduced} />
        </motion.div>

        <div className="opening-foot">
          <span className="foot-location">
            <MapPin size={15} aria-hidden="true" />
            <span>{profile.location}</span>
          </span>
          <a className="about-link" href="#about"><ArrowDown size={16} /> About me</a>
          <div className="opening-foot-links">
            <a href={profile.contact.github} aria-label="GitHub" target="_blank" rel="noreferrer"><Github size={19} /></a>
            <a href={profile.contact.linkedin} aria-label="LinkedIn" target="_blank" rel="noreferrer"><Linkedin size={19} /></a>
            <a href="#contact">Get in touch <ArrowUpRight size={15} /></a>
          </div>
        </div>
      </div>
    </section>
  );
}
