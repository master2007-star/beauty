import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import type { Subcategory } from '../types';
export function CategoryGrid(_props: {onSelectSubcategory:(sub:Subcategory)=>void;selectedSubcategory:Subcategory|'all'}) {
  const categories=[['Skincare','serums','Your everyday essentials'],['Makeup','lipstick','A little self-expression'],['Fragrance','body-care','Find your signature'],['Sunscreen','sunscreen','Your daily protection']];
  return <section id="categories" className="pw-categories"><div className="pw-section-heading"><div><p className="pw-eyebrow">FIND YOUR BEAUTY RITUAL</p><h2>Something for <em>every you.</em></h2></div><Link to="/search">Explore all beauty ↗</Link></div><div className="pw-category-grid">{categories.map(([name,image,copy],i)=><motion.div key={name} initial={{opacity:0,y:50,rotateX:12,z:-80}} whileInView={{opacity:1,y:0,rotateX:0,z:0}} viewport={{once:true}} transition={{duration:.65,delay:i*.08}}><Link to={`/search?q=${name}`}><img src={`${import.meta.env.BASE_URL}images/categories/${image}.webp`} alt="" width="480" height="480" loading="lazy"/><span><small>{copy}</small><strong>{name}</strong><ArrowUpRight size={22}/></span></Link></motion.div>)}</div></section>;
}
