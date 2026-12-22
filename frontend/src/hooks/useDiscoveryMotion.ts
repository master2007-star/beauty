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
  pullback: number;
  turn: number;
  zoom: number;
  gather: number;
  fall: number;
  draw?: () => void;
}

export function useDiscoveryMotion(
  home: RefObject<HTMLDivElement | null>,
  poseRef: RefObject<BottlePose>,
  featuredCount: number,
  sunscreenCount: number,
) {
  useGSAP(() => {
    const root = home.current;
    const hero = root?.querySelector<HTMLElement>('.pw-hero');
    if (!root || !hero || typeof window.matchMedia !== 'function') return;
    const pose = poseRef.current;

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

      const headline = hero.querySelector('#hero-title');
      // Transform the artwork shared by both the SVG poster and the WebGL scene.
      const bottle = hero.querySelector('.velune-art');
      const pipette = hero.querySelector('.velune-poster-pipette');
      const stem = hero.querySelector('.velune-poster-stem');
      const drop = hero.querySelector('.velune-poster-drop');
      gsap.set(drop, { svgOrigin: '240 216' });
      // On short screens, let the visitor reach the artwork before holding it in view.
      gsap.timeline({
        defaults: { ease: 'sine.inOut' },
        onUpdate: () => pose.draw?.(),
        scrollTrigger: {
          trigger: hero,
          start: () => hero.offsetHeight > window.innerHeight ? 'bottom bottom' : 'top top',
          end: '+=150%',
          pin: true,
          scrub: true,
        },
      })
        .fromTo(bottle, { scale: 1, rotation: 0, y: 0 }, {
          scale: 1.15, rotation: -4, y: -48, duration: 1, ease: 'none',
        }, 0)
        .to(headline, { opacity: .15, y: -64, duration: .8, ease: 'none' }, 0)
        .to(pose, { zoom: 1, turn: -1, duration: .18 }, 0)
        .to(pose, { lift: 1, pullback: 1, turn: 1, zoom: 0, duration: .25 }, .18)
        .to(pipette, { y: -100, duration: .25 }, .18)
        .to(stem, { opacity: 1, duration: .09 }, .23)
        .to(pose, { gather: 1, duration: .14 }, .43)
        .fromTo(drop, { scale: .25 }, { scale: 1, opacity: 1, duration: .14 }, .43)
        .to(pose, { fall: 1, duration: .19, ease: 'power2.in' }, .57)
        .to(drop, { y: 37, scaleX: .72, scaleY: 1.25, duration: .19, ease: 'power2.in' }, .57)
        .to(drop, { opacity: 0, duration: .06 }, .72)
        .to(pose, { lift: 0, pullback: 0, turn: 0, duration: .22 }, .78)
        .to(stem, { opacity: 0, duration: .09 }, .89)
        .to(pipette, { y: 0, duration: .22 }, .78);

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
      root.querySelectorAll('.hero-inner, .pw-section, .pw-edit').forEach(section => resize.observe(section));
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
