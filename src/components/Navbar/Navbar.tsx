import React, { useState, useEffect } from 'react';
import { PORTFOLIO_DATA } from '../../config/portfolioData';
import { Menu, X } from 'lucide-react';
import './Navbar.css';

export const Navbar: React.FC = () => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('home');

  // Prevent background scrolling when mobile menu is open
  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  // Close mobile menu on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const headings = PORTFOLIO_DATA.navItems.map(item => ({
      id: item.href.slice(1),
      heading: document.querySelector(item.href + ' h2')
    }));
    function update() {
      const line = (document.querySelector('.navbar-header')?.getBoundingClientRect().bottom ?? 72) + 30;
      let current = 'home';
      for (const { id, heading } of headings) {
        if (heading && heading.getBoundingClientRect().top <= line) current = id;
      }
      setActiveSection(current);
      setIsScrolled(window.scrollY > 20);
    }
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <header className={`navbar-header ${isScrolled ? 'is-scrolled' : ''}`}>
      <div className="navbar-container">
        {/* Brand Name */}
        <a
          href="#home"
          className="navbar-brand"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Vishaal A K Portfolio Home"
        >
          <span className="brand-name">{PORTFOLIO_DATA.name}</span>
        </a>

        {/* Desktop Nav Items */}
        <nav className="navbar-nav-desktop" aria-label="Main Navigation">
          <ul className="nav-list">
            {PORTFOLIO_DATA.navItems.map((item) => {
              const sectionId = item.href.substring(1);
              const isActive = activeSection === sectionId;
              return (
                <li key={item.label} className="nav-item">
                  <a
                    href={item.href}
                    aria-current={isActive ? 'location' : undefined}
                    className={`nav-link ${isActive ? 'active' : ''}`}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    <span className="nav-text">{item.label}</span>
                    {isActive && <span className="nav-active-dot" />}
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Mobile Header Actions */}
        <div className="mobile-header-actions">
          <button
            type="button"
            className="mobile-menu-toggle"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-expanded={mobileMenuOpen}
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Backdrop */}
      {mobileMenuOpen && (
        <div
          className="mobile-nav-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Mobile Nav Drawer */}
      <div className={`mobile-nav-drawer ${mobileMenuOpen ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label="Mobile Navigation Menu">
        <div className="mobile-drawer-header">
          <span className="mobile-drawer-title">Navigation</span>
          <button
            type="button"
            className="mobile-drawer-close"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>
        <nav className="mobile-nav-links" aria-label="Mobile Navigation Links">
          {PORTFOLIO_DATA.navItems.map((item) => {
            const sectionId = item.href.substring(1);
            const isActive = activeSection === sectionId;
            return (
              <a
                key={item.label}
                href={item.href}
                aria-current={isActive ? 'location' : undefined}
                className={`mobile-nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <span className="mobile-nav-label">{item.label}</span>
                {isActive && <span className="nav-active-dot" style={{ marginLeft: 'auto' }} />}
              </a>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
