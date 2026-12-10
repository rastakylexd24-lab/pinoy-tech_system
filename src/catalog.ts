const devices = [
  ["C03","indoor-mini","Indoor Mini Camera","Smart Cameras",1599,22,"Check on pets and indoor spaces from your phone.",["1080p video","Two-way audio","Privacy mode"]],
  ["C04","video-doorbell","Video Doorbell","Smart Cameras",2799,9,"See visitors and answer the door remotely.",["1440p video","Motion notifications","Rechargeable battery"]],
  ["C05","outdoor-spotlight","Outdoor Spotlight Camera","Smart Cameras",3899,6,"Light up outdoor activity as it happens.",["2K video","IP65 housing","Motion-activated spotlight"]],
  ["P02","energy-plug","Energy Monitor Plug","Smart Plugs",749,16,"Track appliance power use and schedule switch-off times.",["16 A maximum","Energy history","2.4 GHz Wi-Fi"]],
  ["P03","outdoor-plug","Outdoor Smart Plug","Smart Plugs",1099,4,"Schedule covered patio lights and outdoor decorations.",["IP44 enclosure","Timer control","Weather-resistant cover"]],
  ["P04","smart-power-strip","Smart Power Strip","Smart Plugs",1549,12,"Control multiple desk devices from one outlet.",["Three controlled outlets","USB charging","Overload protection"]],
  ["L02","tunable-bulb","Tunable White Bulb","Smart Lighting",549,30,"Shift from warm evening light to crisp task lighting.",["E27 base","9 W","2700–6500 K"]],
  ["L03","rgb-light-strip","RGB Light Strip","Smart Lighting",1199,13,"Add adjustable accent lighting under shelves and desks.",["5 m strip","App scenes","Adhesive backing"]],
  ["L04","smart-dimmer","Smart Wall Dimmer","Smart Lighting",1399,0,"Adjust compatible dimmable lighting from the wall or app.",["Dimmable LED support","Neutral required","Scheduling"]],
  ["S01","contact-sensor","Door & Window Sensor","Sensors & Hubs",599,19,"Receive an alert when a protected opening changes state.",["Zigbee 3.0","Magnetic contact","Hub required"]],
  ["S02","motion-sensor","Motion Sensor","Sensors & Hubs",799,11,"Trigger automations when someone enters a room.",["Zigbee 3.0","Passive infrared","Hub required"]],
  ["S03","smart-hub","Smart Home Hub","Sensors & Hubs",1899,8,"Connect compatible sensors and coordinate home routines.",["Zigbee 3.0","Ethernet","Local routines"]],
] as const;

const bundles = [
  ["B03","entry-watch-kit","Entry Watch Bundle",4599,"Monitor your entry and get alerts when the door opens.",["video-doorbell","contact-sensor","smart-hub"]],
  ["B04","desk-efficiency-kit","Desk Efficiency Bundle",2599,"Control desk power and tune your lighting for work.",["energy-plug","smart-power-strip","tunable-bulb"]],
  ["B05","ambient-room-kit","Ambient Room Bundle",1599,"Build coordinated lighting scenes for a living room.",["tunable-bulb","rgb-light-strip"]],
  ["B06","pet-check-kit","Pet Check Bundle",2299,"Check in on pets and schedule a nearby lamp.",["indoor-mini","energy-plug"]],
] as const;

export const additions = [
  ...devices.map(([code,id,name,category,price,stock,description,specs], i) => ({
    id, name: `PinoyTech ${name}`, category, price, stock, description, specs: [...specs],
    sku: `PT-${code}`, warranty: i === 2 ? 24 : 12, eligible: category === "Smart Cameras" || id === "smart-dimmer",
    accent: "blue", image: `/products/${id}.webp`,
  })),
  ...bundles.map(([code,id,name,price,description,components], i) => ({
    id, name: `PinoyTech ${name}`, category: "Bundles", price, stock: 0, description,
    specs: components.map(id => devices.find(device => device[1] === id)![2]), components: [...components],
    sku: `PT-${code}`, warranty: 12, eligible: i === 0 || i === 3, bundle: true, accent: "violet", image: `/products/${id}.webp`,
  })),
];
