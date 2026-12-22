// Demo price bands. Illustrative only: NOT market prices, never use them to quote a real job.
// Replace with your own rates file (same shape) via the `rates` argument of estimate().

export const DEMO_RATES = {
  "version": "demo-2026.12",
  "note": "示範用的價格區間，只為了讓原型跑得起來；不是市場行情，不能拿去報價。",
  "regions": {
    "north": {
      "label": "北部",
      "k": 1.0
    },
    "central": {
      "label": "中部",
      "k": 0.9
    },
    "south": {
      "label": "南部",
      "k": 0.88
    },
    "east": {
      "label": "東部",
      "k": 1.05
    }
  },
  "grades": {
    "basic": {
      "label": "基本",
      "k": 0.8
    },
    "standard": {
      "label": "標準",
      "k": 1.0
    },
    "fine": {
      "label": "講究",
      "k": 1.35
    }
  },
  "rows": {
    "demo.wall": {
      "unit": "m²",
      "low": 600,
      "high": 1000
    },
    "demo.floor": {
      "unit": "m²",
      "low": 350,
      "high": 600
    },
    "demo.wallTile": {
      "unit": "m²",
      "low": 400,
      "high": 650
    },
    "demo.door": {
      "unit": "樘",
      "low": 800,
      "high": 1500
    },
    "demo.debris": {
      "unit": "車",
      "low": 6000,
      "high": 9000
    },
    "masonry.brick": {
      "unit": "m²",
      "low": 2800,
      "high": 4000
    },
    "masonry.lightweight": {
      "unit": "m²",
      "low": 1500,
      "high": 2500
    },
    "masonry.opening": {
      "unit": "處",
      "low": 3500,
      "high": 6000
    },
    "wet.waterproof": {
      "unit": "m²",
      "low": 600,
      "high": 1000
    },
    "wet.floorTile": {
      "unit": "m²",
      "low": 2200,
      "high": 3800,
      "withMaterial": true
    },
    "wet.wallTile": {
      "unit": "m²",
      "low": 2400,
      "high": 4000,
      "withMaterial": true
    },
    "floor.laminate": {
      "unit": "坪",
      "low": 4500,
      "high": 7500,
      "withMaterial": true
    },
    "floor.spc": {
      "unit": "坪",
      "low": 3200,
      "high": 5000,
      "withMaterial": true
    },
    "ceiling.flat": {
      "unit": "坪",
      "low": 3200,
      "high": 4800
    },
    "paint.wall": {
      "unit": "坪",
      "low": 800,
      "high": 1400
    },
    "paint.ceiling": {
      "unit": "坪",
      "low": 700,
      "high": 1200
    },
    "cab.tall": {
      "unit": "尺",
      "low": 5500,
      "high": 8000
    },
    "cab.mid": {
      "unit": "尺",
      "low": 4000,
      "high": 6000
    },
    "cab.low": {
      "unit": "尺",
      "low": 3500,
      "high": 5500
    },
    "sys.tall": {
      "unit": "尺",
      "low": 4500,
      "high": 7000
    },
    "sys.low": {
      "unit": "尺",
      "low": 3000,
      "high": 4500
    },
    "kitchen.set": {
      "unit": "尺",
      "low": 6000,
      "high": 11000,
      "withMaterial": true
    },
    "door.wood": {
      "unit": "樘",
      "low": 12000,
      "high": 20000
    },
    "door.slide": {
      "unit": "樘",
      "low": 18000,
      "high": 30000
    },
    "door.bath": {
      "unit": "樘",
      "low": 8000,
      "high": 15000
    },
    "elec.outlet": {
      "unit": "口",
      "low": 1200,
      "high": 2000
    },
    "elec.light": {
      "unit": "口",
      "low": 800,
      "high": 1400
    },
    "elec.data": {
      "unit": "口",
      "low": 1500,
      "high": 2500
    },
    "elec.circuit220": {
      "unit": "迴",
      "low": 4500,
      "high": 7000
    },
    "plumb.point": {
      "unit": "處",
      "low": 2500,
      "high": 4500
    },
    "misc.protect": {
      "unit": "坪",
      "low": 300,
      "high": 600
    },
    "misc.clean": {
      "unit": "坪",
      "low": 500,
      "high": 900
    }
  }
};
