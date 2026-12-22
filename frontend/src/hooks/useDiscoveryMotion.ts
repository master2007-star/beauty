import type { RefObject } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import Lenis from 'lenis';

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  gsap.registerPlugin(ScrollTrigger, useGSAP);
}

export interface BottlePose {
  lift: number;
  macro: number;
  gather: number;
  fall: number;
  ripple: number;
  draw?: (progress: number) => void;
}

export function useDiscoveryMotion(
  home: RefObject<HTMLDivElement | null>,
  poseRef: RefObject<BottlePose>,
  sceneReady: boolean,
  featuredCount: number,
  sunscreenCount: number,
) {
  useGSAP(() => {
    const root = home.current;
    const hero = root?.querySelector<HTMLElement>('.pw-hero');
    if (!sceneReady || !root || !hero) return;
    const pose = poseRef.current;
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const anchor = document.getElementById(window.location.hash.slice(1));
      const scrollPadding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
      const restoreAnchor = anchor && root.contains(anchor) &&
        (window.scrollY === 0 || Math.abs(anchor.getBoundingClientRect().top - scrollPadding) < 2);
      const shelf = root.querySelector('#shelf-search');
      const shelfTop = shelf?.getBoundingClientRect().top;

      const timeline = gsap.timeline({
        defaults: { ease: 'sine.inOut' },
        onUpdate(this: gsap.core.Timeline) {
          pose.draw?.(this.progress());
        },
        scrollTrigger: {
          trigger: hero,
          start: 'top top',
          end: () => window.matchMedia('(max-width: 760px)').matches ? '+=215%' : '+=310%',
          pin: true,
          scrub: true,
          refreshPriority: 1,
        },
      });
      timeline
        .addLabel('lift', .03)
        .addLabel('gather', .29)
        .addLabel('fall', .56)
        .addLabel('impact', .74)
        .to('#hero-title', { opacity: 0, y: -18, duration: .13 }, 'lift')
        .to(pose, { lift: 1, duration: .26 }, 'lift')
        .to(pose, { macro: 1, duration: .16 }, 'gather')
        .to(pose, { gather: 1, duration: .20 }, 'gather+=.05')
        .to(pose, { fall: 1, duration: .18, ease: 'power2.in' }, 'fall')
        .to(pose, { ripple: 1, duration: .26, ease: 'none' }, 'impact')
        .to('.velune-stage', { opacity: 0, duration: .11 }, .89)
        .fromTo('.hero-scroll i', { scaleX: 0 }, { scaleX: 1, duration: 1, ease: 'none' }, 0);

      ScrollTrigger.refresh();
      // The scene can finish after the router has already scrolled to a section.
      if (restoreAnchor) {
        anchor.scrollIntoView();
      } else if (shelf && shelfTop !== undefined && shelfTop <= 0) {
        window.scrollBy({ top: shelf.getBoundingClientRect().top - shelfTop, behavior: 'instant' });
      }
      return () => {
        Object.assign(pose, { lift: 0, macro: 0, gather: 0, fall: 0, ripple: 0 });
        pose.draw?.(0);
      };
    }, hero);
    return () => media.revert();
  }, { scope: home, dependencies: [sceneReady], revertOnUpdate: true });

  useGSAP(() => {
    const root = home.current;
    if (!root || typeof window.matchMedia !== 'function') return;
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const lenis = new Lenis({
        autoRaf: false,
        anchors: true,
        allowNestedScroll: true,
        stopInertiaOnNavigate: true,
      });
      const unsubscribe = lenis.on('scroll', () => ScrollTrigger.update());
      const tick = (time: number) => lenis.raf(time * 1000);
      gsap.ticker.add(tick, false, true);
      gsap.ticker.lagSmoothing(0);

      const marquee = root.querySelector('[data-scroll-marquee] .marquee-track');
      const kickMarquee = gsap.quickTo(marquee, 'x', { duration: .28, ease: 'power2.out' });
      const settleMarquee = () => kickMarquee(0);
      ScrollTrigger.addEventListener('scrollEnd', settleMarquee);
      root.querySelectorAll<HTMLElement>('[data-scroll-marquee], .pw-section, .pw-edit, .product-track').forEach(element => {
        if (element.matches('[data-scroll-marquee]')) {
          gsap.fromTo(marquee, { xPercent: -12 }, {
            xPercent: -36,
            ease: 'none',
            scrollTrigger: {
              trigger: element,
              start: 'top bottom',
              end: 'bottom top',
              scrub: true,
              onUpdate: self => kickMarquee(self.isActive ? gsap.utils.clamp(-70, 70, self.getVelocity() * -.035) : 0),
            },
          });
        } else if (element.matches('.product-track')) {
          gsap.fromTo(element.querySelectorAll('.product-media'), { yPercent: 10, scale: 1.04 }, {
            yPercent: -10,
            ease: 'none',
            scrollTrigger: { trigger: element, start: 'top bottom', end: 'bottom top', scrub: true },
          });
        } else {
          // Keep the section itself stationary so hash links land below the fixed header.
          gsap.fromTo(element.children, { y: 60, opacity: 0 }, {
            y: 0,
            opacity: 1,
            clearProps: 'opacity,transform',
            duration: .7,
            ease: 'power2.out',
            scrollTrigger: {
              trigger: element,
              start: 'top 90%',
              toggleActions: 'play none none none',
              once: true,
            },
          });
        }
      });

      const refresh = () => ScrollTrigger.refresh();
      // Catalogue updates can change the height of a rail after the initial render.
      const resize = new ResizeObserver(refresh);
      root.querySelectorAll('.shelf-search, .pw-section, .pw-edit').forEach(section => resize.observe(section));
      const reset = () => lenis.reset();
      window.addEventListener('popstate', reset);
      return () => {
        resize.disconnect();
        ScrollTrigger.removeEventListener('scrollEnd', settleMarquee);
        window.removeEventListener('popstate', reset);
        gsap.ticker.remove(tick);
        gsap.ticker.lagSmoothing(500, 33);
        unsubscribe();
        lenis.destroy();
      };
    }, root);
    return () => media.revert();
  }, { scope: home, dependencies: [featuredCount, sunscreenCount], revertOnUpdate: true });
}
