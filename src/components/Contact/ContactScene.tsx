import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { useRef } from 'react';
import { PORTFOLIO_DATA } from '../../config/portfolioData';
import './ContactScene.css';

export function ContactScene() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({target:ref,offset:['start start','end end']});
  const scale = useTransform(scrollYProgress,[0,.7,1],[.28,2.6,3.8]);
  const y = useTransform(scrollYProgress,[0,.75,1],['58vh','12vh','0vh']);
  const filter = useTransform(scrollYProgress,[0,.48,.72],['blur(9px)','blur(1.8px)','blur(0px)']);
  const opacity = useTransform(scrollYProgress,[0,.25,.64],[.08,.42,1]);
  const night = useTransform(scrollYProgress,[.78,1],['-110%', '0%']);
  const ink = useTransform(scrollYProgress,[.25,.48],['#201725','#f6ecfb']);
  return <div ref={ref} className="contact-scene">
    <div className="contact-stage">
      <motion.div aria-hidden="true" className="contact-light" style={{scale:reduced?3:scale,y:reduced?0:y}}/>
      <motion.div aria-hidden="true" className="contact-night" style={{y:reduced?0:night}}/>
      <div className="contact-invitation">
        <motion.p style={{color:reduced?'#f6ecfb':ink}}>Open to research, innovation and collaboration.</motion.p>
        <motion.a href={'mailto:'+PORTFOLIO_DATA.contact.email}
          style={{filter:reduced?'none':filter,opacity:reduced?1:opacity}}>Let's connect.</motion.a>
      </div>
    </div>
  </div>;
}

