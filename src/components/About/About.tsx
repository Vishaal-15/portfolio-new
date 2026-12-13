import { RevealHeading } from '../Common/RevealHeading';
import React from 'react';
import { motion, useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react';
import { ProfileTerminal } from './ProfileTerminal';
import { CapabilityPreview } from './CapabilityPreview';
import { ProfileMetadata } from './ProfileMetadata';
import { PhilosophyCard } from './PhilosophyCard';
import './About.css';

interface AboutProps {
  sectionRef: React.RefObject<HTMLElement>;
  entryProgress: MotionValue<number>;
}

export function About({ sectionRef, entryProgress }: AboutProps) {
  const reduced = useReducedMotion();
  // Arrive smoothly right as the Astra starburst clears across the viewport, with zero staggered delay.
  const smoothEntry = useSpring(entryProgress, { stiffness: 110, damping: 22, mass: 0.5 });
  const opacity = useTransform(smoothEntry, [0.16, 0.42], [0, 1]);
  const y = useTransform(smoothEntry, [0.16, 0.42], [22, 0]);

  return (
    <section ref={sectionRef} id="about" className="about-section" aria-label="About Vishaal A K">
      <motion.div className="about-container" style={reduced ? undefined : { opacity, y }}>
        {/* Section Header */}
        <div className="about-section-header">
          <RevealHeading className="section-main-title">
            Academic Foundations <span className="text-accent">&amp;</span> Lab Research
          </RevealHeading>

          <div className="section-subtext">
            <span></span>
          </div>
        </div>

        {/* Two-Column About Grid */}
        <div className="about-grid">
          {/* Left Column: Narrative Terminal & Capabilities Preview */}
          <div className="about-left-col">
            <ProfileTerminal />
            <CapabilityPreview />
          </div>

          {/* Right Column: Dossier Metadata & Philosophy */}
          <div className="about-right-col">
            <ProfileMetadata />
            <PhilosophyCard />
          </div>
        </div>
      </motion.div>
    </section>
  );
}
