import React from 'react';
import { PortfolioMotion } from './PortfolioMotion';
import { useScroll, useTransform } from 'motion/react';
import { ThemeProvider } from './context/ThemeContext';
import { Navbar } from './components/Navbar/Navbar';
import { Hero } from './components/Hero/Hero';
import { AstraFieldCanvas } from './components/Hero/AstraFieldCanvas';
import { About } from './components/About/About';
import { Experience } from './components/Experience/Experience';
import { Projects } from './components/Projects/Projects';
import { Research } from './components/Research/Research';
import { Skills } from './components/Skills/Skills';
import { Contact } from './components/Contact/Contact';
import { ContactScene } from './components/Contact/ContactScene';
import { Footer } from './components/Footer/Footer';

export const App: React.FC = () => {
  const hero = React.useRef<HTMLElement>(null);
  const about = React.useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: about, offset: ['start end', 'start start'] });
  const { scrollYProgress: aboutLeaveProgress } = useScroll({ target: about, offset: ['end end', 'end start'] });
  // Sample one timeline for the fixed stage and DOM so scroll-padding offsets never split their timing.
  const transitionProgress = useTransform(() => scrollYProgress.get());
  const stageFadeOut = useTransform(aboutLeaveProgress, [0.15, 0.85], [1, 0]);

  return (
    <ThemeProvider>
      <div className="portfolio-app-root">
        {/* Subtle modern ambient background mesh */}
        <div className="bg-grid-overlay" aria-hidden="true" />

        {/* Fixed Sticky Header */}
        <a className="skip" href="#main-content">Skip to content</a><PortfolioMotion /><Navbar />

        {/* Main Content Area */}
        <main id="main-content">
          <AstraFieldCanvas
            heroRef={hero}
            scrollProgress={transitionProgress}
            stageOpacity={stageFadeOut}
          />
          <Hero heroRef={hero} exitProgress={transitionProgress} />
          <About sectionRef={about} entryProgress={transitionProgress} />
          <Experience />
          <Projects />
          <Research />
          <Skills />
          <Contact />
        </main>

        {/* Final Footer Section */}
        <ContactScene /> <Footer />
      </div>
    </ThemeProvider>
  );
};

export default App;
