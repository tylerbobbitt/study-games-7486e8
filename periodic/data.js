/* The 118 elements: number, symbol, name, standard atomic weight (rounded; [n] = mass number of the
   longest-lived isotope for elements with no stable form), category.
   Categories: al = alkali metal, ae = alkaline earth metal, tm = transition metal, pt = post-transition metal,
   md = metalloid, nm = other nonmetal, ha = halogen, ng = noble gas, la = lanthanide, ac = actinide.
   Elements 104+ have only been made a few atoms at a time: their categories follow their place in the table. */
window.ELEMENT_ROWS = `
1|H|Hydrogen|1.008|nm
2|He|Helium|4.0026|ng
3|Li|Lithium|6.94|al
4|Be|Beryllium|9.0122|ae
5|B|Boron|10.81|md
6|C|Carbon|12.011|nm
7|N|Nitrogen|14.007|nm
8|O|Oxygen|15.999|nm
9|F|Fluorine|18.998|ha
10|Ne|Neon|20.180|ng
11|Na|Sodium|22.990|al
12|Mg|Magnesium|24.305|ae
13|Al|Aluminium|26.982|pt
14|Si|Silicon|28.085|md
15|P|Phosphorus|30.974|nm
16|S|Sulfur|32.06|nm
17|Cl|Chlorine|35.45|ha
18|Ar|Argon|39.95|ng
19|K|Potassium|39.098|al
20|Ca|Calcium|40.078|ae
21|Sc|Scandium|44.956|tm
22|Ti|Titanium|47.867|tm
23|V|Vanadium|50.942|tm
24|Cr|Chromium|51.996|tm
25|Mn|Manganese|54.938|tm
26|Fe|Iron|55.845|tm
27|Co|Cobalt|58.933|tm
28|Ni|Nickel|58.693|tm
29|Cu|Copper|63.546|tm
30|Zn|Zinc|65.38|tm
31|Ga|Gallium|69.723|pt
32|Ge|Germanium|72.630|md
33|As|Arsenic|74.922|md
34|Se|Selenium|78.971|nm
35|Br|Bromine|79.904|ha
36|Kr|Krypton|83.798|ng
37|Rb|Rubidium|85.468|al
38|Sr|Strontium|87.62|ae
39|Y|Yttrium|88.906|tm
40|Zr|Zirconium|91.224|tm
41|Nb|Niobium|92.906|tm
42|Mo|Molybdenum|95.95|tm
43|Tc|Technetium|[98]|tm
44|Ru|Ruthenium|101.07|tm
45|Rh|Rhodium|102.91|tm
46|Pd|Palladium|106.42|tm
47|Ag|Silver|107.87|tm
48|Cd|Cadmium|112.41|tm
49|In|Indium|114.82|pt
50|Sn|Tin|118.71|pt
51|Sb|Antimony|121.76|md
52|Te|Tellurium|127.60|md
53|I|Iodine|126.90|ha
54|Xe|Xenon|131.29|ng
55|Cs|Caesium|132.91|al
56|Ba|Barium|137.33|ae
57|La|Lanthanum|138.91|la
58|Ce|Cerium|140.12|la
59|Pr|Praseodymium|140.91|la
60|Nd|Neodymium|144.24|la
61|Pm|Promethium|[145]|la
62|Sm|Samarium|150.36|la
63|Eu|Europium|151.96|la
64|Gd|Gadolinium|157.25|la
65|Tb|Terbium|158.93|la
66|Dy|Dysprosium|162.50|la
67|Ho|Holmium|164.93|la
68|Er|Erbium|167.26|la
69|Tm|Thulium|168.93|la
70|Yb|Ytterbium|173.05|la
71|Lu|Lutetium|174.97|la
72|Hf|Hafnium|178.49|tm
73|Ta|Tantalum|180.95|tm
74|W|Tungsten|183.84|tm
75|Re|Rhenium|186.21|tm
76|Os|Osmium|190.23|tm
77|Ir|Iridium|192.22|tm
78|Pt|Platinum|195.08|tm
79|Au|Gold|196.97|tm
80|Hg|Mercury|200.59|tm
81|Tl|Thallium|204.38|pt
82|Pb|Lead|207.2|pt
83|Bi|Bismuth|208.98|pt
84|Po|Polonium|[209]|pt
85|At|Astatine|[210]|ha
86|Rn|Radon|[222]|ng
87|Fr|Francium|[223]|al
88|Ra|Radium|[226]|ae
89|Ac|Actinium|[227]|ac
90|Th|Thorium|232.04|ac
91|Pa|Protactinium|231.04|ac
92|U|Uranium|238.03|ac
93|Np|Neptunium|[237]|ac
94|Pu|Plutonium|[244]|ac
95|Am|Americium|[243]|ac
96|Cm|Curium|[247]|ac
97|Bk|Berkelium|[247]|ac
98|Cf|Californium|[251]|ac
99|Es|Einsteinium|[252]|ac
100|Fm|Fermium|[257]|ac
101|Md|Mendelevium|[258]|ac
102|No|Nobelium|[259]|ac
103|Lr|Lawrencium|[266]|ac
104|Rf|Rutherfordium|[267]|tm
105|Db|Dubnium|[268]|tm
106|Sg|Seaborgium|[269]|tm
107|Bh|Bohrium|[270]|tm
108|Hs|Hassium|[269]|tm
109|Mt|Meitnerium|[278]|tm
110|Ds|Darmstadtium|[281]|tm
111|Rg|Roentgenium|[282]|tm
112|Cn|Copernicium|[285]|tm
113|Nh|Nihonium|[286]|pt
114|Fl|Flerovium|[289]|pt
115|Mc|Moscovium|[290]|pt
116|Lv|Livermorium|[293]|pt
117|Ts|Tennessine|[294]|ha
118|Og|Oganesson|[294]|ng
`;
window.ELEMENT_CATS = {
	al: { name: 'Alkali metals', one: 'alkali metal', color: '#ff7a7a' },
	ae: { name: 'Alkaline earth metals', one: 'alkaline earth metal', color: '#ffb067' },
	tm: { name: 'Transition metals', one: 'transition metal', color: '#e9c46a' },
	pt: { name: 'Post-transition metals', one: 'post-transition metal', color: '#8fd694' },
	md: { name: 'Metalloids', one: 'metalloid', color: '#5cc8b0' },
	nm: { name: 'Other nonmetals', one: 'nonmetal', color: '#7ab8ff' },
	ha: { name: 'Halogens', one: 'halogen', color: '#9d8cff' },
	ng: { name: 'Noble gases', one: 'noble gas', color: '#d78bff' },
	la: { name: 'Lanthanides', one: 'lanthanide', color: '#ff8fc7' },
	ac: { name: 'Actinides', one: 'actinide', color: '#ff9fa8' },
};
// other accepted spellings
window.ELEMENT_ALTS = { Al: ['Aluminum'], S: ['Sulphur'], Cs: ['Cesium'] };
