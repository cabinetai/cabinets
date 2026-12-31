/* The example: Willow & Clay, a made-up pottery studio and online shop run by Jo, with Sam helping in the studio, and a
   Customer Manager answering email and WhatsApp. Shown until the desk holds the person's own records, moved so that
   Tuesday, December 15, 2026 is today; its clock stays at 17:20, just after the 17:00 reply round. Built from the
   design's example.json by cabinets-niche-research/designs/support-v1/template/build-template.js, in the shape
   desk/data/support.json has. */
window.SUPPORT_SAMPLE = {
  "business": "Willow & Clay",
  "about": "Pottery studio and online shop",
  "signoff": "Jo, Willow & Clay",
  "now": "17:20",
  "team": [
    {
      "id": "jo",
      "name": "Jo",
      "role": "Owner"
    },
    {
      "id": "sam",
      "name": "Sam",
      "role": "Studio helper"
    }
  ],
  "me": "jo",
  "connected": {
    "gmail": true,
    "whatsapp": true,
    "shopify": true
  },
  "hours": [
    null,
    [
      540,
      1080
    ],
    [
      540,
      1080
    ],
    [
      540,
      1080
    ],
    [
      540,
      1080
    ],
    [
      540,
      1080
    ],
    [
      540,
      1080
    ]
  ],
  "targets": {
    "urgent": {
      "first": 60,
      "resolve": 540
    },
    "normal": {
      "first": 240,
      "resolve": 1620
    },
    "low": {
      "first": 540,
      "resolve": 2700
    }
  },
  "rules": [
    {
      "id": "r1",
      "text": "Refunds and cancellations go to Jo",
      "on": true,
      "hits": 3
    },
    {
      "id": "r2",
      "text": "VIP customers are urgent",
      "on": true,
      "hits": 1
    },
    {
      "id": "r3",
      "text": "Class bookings and date changes go to Sam",
      "on": true,
      "hits": 3
    },
    {
      "id": "r4",
      "text": "Angry words, or a third message about one order, make it urgent",
      "on": true,
      "hits": 1
    },
    {
      "id": "r5",
      "text": "Reply in the language the customer wrote in",
      "on": true,
      "hits": 1
    },
    {
      "id": "r6",
      "text": "Wholesale questions go to Jo",
      "on": false,
      "hits": 0
    }
  ],
  "answers": [
    {
      "id": "opening-hours",
      "title": "Opening hours",
      "topic": "Hours",
      "used": 46,
      "text": "Hi {first_name}, we are open Tuesday to Saturday 10 to 6 and Sunday 10 to 4. Closed on Monday.\n\n{signoff}"
    },
    {
      "id": "class-prices",
      "title": "Class prices",
      "topic": "Classes",
      "used": 38,
      "text": "Hi {first_name}, the beginners class is $45 and the wheel class is $60. Clay, tools and firing are included.\n\n{signoff}"
    },
    {
      "id": "delivery-times",
      "title": "Delivery times",
      "topic": "Delivery",
      "used": 52,
      "text": "Hi {first_name}, order {order_number} left us {day}. It takes three to five days to arrive. Tracking: {tracking}.\n\n{signoff}"
    },
    {
      "id": "damaged-in-the-post",
      "title": "Damaged in the post",
      "topic": "Damaged",
      "used": 14,
      "text": "Hi {first_name}, I am sorry it arrived like that. Send me a photo and we will post you a new one at no cost to you.\n\n{signoff}"
    },
    {
      "id": "gift-vouchers",
      "title": "Gift vouchers",
      "topic": "Vouchers",
      "used": 11,
      "text": "Hi {first_name}, a voucher for any class costs the class price and comes as a printable card by email the same day.\n\n{signoff}"
    },
    {
      "id": "booking-change",
      "title": "Booking change",
      "topic": "Classes",
      "used": 17,
      "text": "Hi {first_name}, no problem. Tell me which date suits you and I will move your place if there is room.\n\n{signoff}"
    },
    {
      "id": "return-address",
      "title": "Return address",
      "topic": "Returns",
      "used": 8,
      "text": "Hi {first_name}, send returns within 30 days to Willow & Clay, 14 Mill Road, Oakland CA 94607.\n\n{signoff}"
    },
    {
      "id": "holding-reply",
      "title": "Holding reply",
      "topic": "Any",
      "used": 6,
      "text": "Hi {first_name}, thank you for your patience. I am looking into this and will write again by {day}.\n\n{signoff}"
    }
  ],
  "articles": [
    {
      "id": "shipping-abroad",
      "title": "Shipping outside the US",
      "type": "FAQ",
      "status": "published",
      "review": "2027-01-24",
      "from": [
        "T-1031",
        "T-1052"
      ],
      "by": "Customer Manager, from 2 solved tickets",
      "body": [
        "We ship to Canada, the UK and the EU.",
        "Two mugs cost $24 to ship and arrive in 7 to 12 working days.",
        "Customs fees, if any, are paid by the customer on delivery."
      ]
    },
    {
      "id": "gift-cards",
      "title": "Gift cards and vouchers",
      "type": "FAQ",
      "status": "published",
      "review": "2026-12-10",
      "from": [
        "T-1040"
      ],
      "by": "Jo",
      "body": [
        "Gift cards work in the online shop. The balance shows at checkout when you enter the code.",
        "Class vouchers come as a printable card by email the same day.",
        "Cards and vouchers last 12 months."
      ]
    },
    {
      "id": "care",
      "title": "Caring for your pottery",
      "type": "How-to",
      "status": "published",
      "review": "2027-01-05",
      "from": [
        "T-1044",
        "T-1066"
      ],
      "by": "Customer Manager, from 2 solved tickets",
      "body": [
        "All mugs, bowls and plates are dishwasher and microwave safe.",
        "Hand washing keeps the glaze bright for longer.",
        "Vases are not food safe inside."
      ]
    },
    {
      "id": "glaze-colours",
      "title": "Why glaze colours vary",
      "type": "Known issue",
      "status": "published",
      "review": "2027-02-13",
      "from": [
        "T-1050",
        "T-1073"
      ],
      "by": "Customer Manager, from 2 solved tickets",
      "body": [
        "Every firing comes out a little different, so no two pieces match the photo exactly.",
        "Darker blues and greens are the most common difference.",
        "Send a photo if a piece looks very different and Jo will look at it."
      ]
    },
    {
      "id": "broken-parcel",
      "title": "What to do if a parcel arrives broken",
      "type": "How-to",
      "status": "draft",
      "review": null,
      "from": [
        "T-1078",
        "T-1081"
      ],
      "by": "Customer Manager, written at the 13:00 round from 2 solved tickets",
      "body": [
        "Take a photo of the piece and the box before you throw anything away.",
        "Reply to your order email or message us on WhatsApp with the photo.",
        "We post a new piece at no cost to you once we see the photo."
      ]
    }
  ],
  "topics": [
    {
      "name": "Where is my order",
      "n": 41,
      "cov": "a:delivery-times"
    },
    {
      "name": "Class prices",
      "n": 27,
      "cov": "a:class-prices"
    },
    {
      "name": "Booking changes",
      "n": 19,
      "cov": "a:booking-change"
    },
    {
      "name": "Gift vouchers",
      "n": 14,
      "cov": "k:gift-cards"
    },
    {
      "name": "Damaged in the post",
      "n": 11,
      "cov": "a:damaged-in-the-post"
    },
    {
      "name": "Returns",
      "n": 9,
      "cov": "a:return-address"
    },
    {
      "name": "Shipping abroad",
      "n": 6,
      "cov": "k:shipping-abroad"
    },
    {
      "name": "Dishwasher and oven safe",
      "n": 5,
      "cov": "k:care"
    },
    {
      "name": "Wholesale prices",
      "n": 3,
      "cov": null
    },
    {
      "name": "Parking near the studio",
      "n": 3,
      "cov": null
    }
  ],
  "weeks": [
    {
      "d": "2026-11-02",
      "n": 118,
      "email": 70,
      "wa": 48,
      "first": 95,
      "res": 20,
      "breach": 6,
      "good": 88,
      "rated": 16
    },
    {
      "d": "2026-11-09",
      "n": 131,
      "email": 76,
      "wa": 55,
      "first": 88,
      "res": 18,
      "breach": 5,
      "good": 90,
      "rated": 19
    },
    {
      "d": "2026-11-16",
      "n": 142,
      "email": 80,
      "wa": 62,
      "first": 102,
      "res": 22,
      "breach": 8,
      "good": 86,
      "rated": 21
    },
    {
      "d": "2026-11-23",
      "n": 176,
      "email": 97,
      "wa": 79,
      "first": 130,
      "res": 27,
      "breach": 14,
      "good": 81,
      "rated": 24
    },
    {
      "d": "2026-11-30",
      "n": 189,
      "email": 104,
      "wa": 85,
      "first": 74,
      "res": 15,
      "breach": 4,
      "good": 92,
      "rated": 27
    },
    {
      "d": "2026-12-07",
      "n": 204,
      "email": 111,
      "wa": 93,
      "first": 61,
      "res": 12,
      "breach": 3,
      "good": 94,
      "rated": 31,
      "soFar": 52,
      "soFarWd": 2
    }
  ],
  "customers": [
    {
      "id": "hannah",
      "name": "Hannah Brooks",
      "phone": "+1 415 555 0121",
      "since": "2026-10-16",
      "orders": [
        {
          "no": 322,
          "items": "Large serving platter",
          "amount": 86,
          "d": "2026-12-08",
          "state": "In transit",
          "shipped": "2026-12-09",
          "track": "RM4398",
          "flag": "No scan since it left"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "ella",
      "name": "Ella Novak",
      "email": "ella@bluedoorcafe.example",
      "since": "2026-12-14",
      "orders": [],
      "notes": "Runs the Blue Door café in Oakland."
    },
    {
      "id": "ben",
      "name": "Ben Carter",
      "email": "ben.carter@example.com",
      "since": "2026-12-15",
      "orders": [],
      "notes": ""
    },
    {
      "id": "dan",
      "name": "Dan Moore",
      "email": "dan.moore@example.com",
      "since": "2026-11-24",
      "orders": [
        {
          "no": 316,
          "items": "Beginners class, last Saturday",
          "amount": 45,
          "d": "2026-11-24",
          "state": "Paid"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "nora",
      "name": "Nora Ellis",
      "phone": "+1 415 555 0101",
      "since": "2026-12-06",
      "orders": [
        {
          "no": 318,
          "items": "Two speckled mugs",
          "amount": 38,
          "d": "2026-12-09",
          "state": "Shipped",
          "shipped": "2026-12-14",
          "track": "RM4471"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "paul",
      "name": "Paul Reyes",
      "email": "paul.reyes@example.com",
      "since": "2026-11-05",
      "orders": [
        {
          "no": 320,
          "items": "Wheel class, this Saturday",
          "amount": 60,
          "d": "2026-12-03",
          "state": "Paid"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "priya",
      "name": "Priya Raman",
      "email": "priya.r@example.com",
      "since": "2026-12-14",
      "orders": [
        {
          "no": 325,
          "items": "Blue glaze vase",
          "amount": 64,
          "d": "2026-12-14",
          "state": "Not shipped"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "mina",
      "name": "Mina Shah",
      "phone": "+1 415 555 0102",
      "since": "2026-12-15",
      "orders": [],
      "notes": ""
    },
    {
      "id": "zoe",
      "name": "Zoe Lambert",
      "email": "zoe.lambert@example.com",
      "phone": "+1 415 555 0130",
      "since": "2026-11-15",
      "orders": [
        {
          "no": 327,
          "items": "Tall mug, ocean glaze",
          "amount": 46,
          "d": "2026-12-10",
          "state": "Delivered"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "greg",
      "name": "Greg Tan",
      "email": "greg.tan@example.com",
      "since": "2026-12-01",
      "orders": [
        {
          "no": 311,
          "items": "Serving bowl",
          "amount": 52,
          "d": "2026-12-07",
          "state": "Delivered"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "marco",
      "name": "Marco Bianchi",
      "email": "marco.bianchi@example.it",
      "since": "2026-12-15",
      "orders": [],
      "notes": "Writes in Italian."
    },
    {
      "id": "chloe",
      "name": "Chloe Martin",
      "email": "chloe.martin@example.com",
      "since": "2025-11-10",
      "vip": true,
      "orders": [
        {
          "no": 319,
          "items": "Set of four plates",
          "amount": 148,
          "d": "2026-12-05",
          "state": "Delivered"
        },
        {
          "no": 301,
          "items": "Wheel class voucher",
          "amount": 60,
          "d": "2026-11-21",
          "state": "Paid"
        },
        {
          "no": 287,
          "items": "Tall vase",
          "amount": 92,
          "d": "2026-10-15",
          "state": "Delivered"
        },
        {
          "no": 240,
          "items": "Dinner set for six",
          "amount": 180,
          "d": "2026-07-18",
          "state": "Delivered"
        },
        {
          "no": 198,
          "items": "Two planters",
          "amount": 36,
          "d": "2026-03-30",
          "state": "Delivered"
        },
        {
          "no": 152,
          "items": "Espresso cups",
          "amount": 24,
          "d": "2025-11-20",
          "state": "Delivered"
        }
      ],
      "notes": "Buys gifts every December. Likes a handwritten card in the box.",
      "via": "shopify"
    },
    {
      "id": "ava",
      "name": "Ava Cole",
      "phone": "+1 415 555 0103",
      "since": "2026-12-15",
      "orders": [],
      "notes": ""
    },
    {
      "id": "fatima",
      "name": "Fatima Noor",
      "phone": "+1 415 555 0140",
      "since": "2026-10-26",
      "orders": [
        {
          "no": 313,
          "items": "Breakfast mug",
          "amount": 28,
          "d": "2026-12-06",
          "state": "Delivered"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "ruth",
      "name": "Ruth Adler",
      "phone": "+1 415 555 0106",
      "since": "2026-11-25",
      "orders": [
        {
          "no": 305,
          "items": "Tall vase",
          "amount": 72,
          "d": "2026-12-03",
          "state": "Delivered"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "omar",
      "name": "Omar Haddad",
      "email": "omar.haddad@example.com",
      "since": "2026-12-14",
      "orders": [],
      "notes": ""
    },
    {
      "id": "leo",
      "name": "Leo Brandt",
      "email": "leo.brandt@example.com",
      "since": "2026-12-10",
      "orders": [],
      "notes": "Custom orders are Jo's call."
    },
    {
      "id": "grace",
      "name": "Grace Kim",
      "email": "grace.kim@example.com",
      "since": "2026-09-16",
      "orders": [
        {
          "no": 276,
          "items": "Speckled mug",
          "amount": 19,
          "d": "2026-09-18",
          "state": "Delivered"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "lucy",
      "name": "Lucy Hart",
      "email": "lucy.hart@example.com",
      "since": "2026-12-12",
      "orders": [
        {
          "no": 330,
          "items": "Two side plates",
          "amount": 34,
          "d": "2026-12-12",
          "state": "Not shipped"
        }
      ],
      "notes": "Moved to 22 Elm St.",
      "via": "shopify"
    },
    {
      "id": "raj",
      "name": "Raj Patel",
      "phone": "+1 415 555 0150",
      "since": "2026-12-15",
      "orders": [],
      "notes": ""
    },
    {
      "id": "iris",
      "name": "Iris Wong",
      "phone": "+1 415 555 0104",
      "since": "2026-09-06",
      "orders": [],
      "notes": ""
    },
    {
      "id": "tom",
      "name": "Tom Ruiz",
      "email": "tom.ruiz@example.com",
      "since": "2026-12-11",
      "orders": [
        {
          "no": 309,
          "items": "Pasta bowls, set of two",
          "amount": 58,
          "d": "2026-12-11",
          "state": "Shipped",
          "shipped": "2026-12-15",
          "track": "RM4502"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "kim",
      "name": "Kim Osei",
      "phone": "+1 415 555 0105",
      "since": "2026-12-08",
      "orders": [
        {
          "no": 314,
          "items": "Small planter",
          "amount": 24,
          "d": "2026-12-08",
          "state": "Delivered"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "sara",
      "name": "Sara Kent",
      "phone": "+1 415 555 0160",
      "since": "2026-12-13",
      "orders": [],
      "notes": ""
    },
    {
      "id": "noah",
      "name": "Noah Fischer",
      "email": "noah.f@example.com",
      "since": "2026-12-05",
      "orders": [
        {
          "no": 312,
          "items": "Espresso cups",
          "amount": 36,
          "d": "2026-12-05",
          "state": "Delivered"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "emma",
      "name": "Emma Wilson",
      "email": "emma.wilson@example.com",
      "since": "2026-12-06",
      "orders": [
        {
          "no": 315,
          "items": "Fruit bowl",
          "amount": 44,
          "d": "2026-12-06",
          "state": "Delivered"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "maya",
      "name": "Maya Lund",
      "phone": "+1 415 555 0170",
      "since": "2026-10-16",
      "orders": [],
      "notes": ""
    },
    {
      "id": "owen",
      "name": "Owen Price",
      "email": "owen.price@example.com",
      "since": "2026-12-14",
      "orders": [
        {
          "no": 331,
          "items": "Gift mug",
          "amount": 26,
          "d": "2026-12-14",
          "state": "Not shipped"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "julia",
      "name": "Julia Costa",
      "phone": "+1 415 555 0180",
      "since": "2026-05-29",
      "orders": [],
      "notes": ""
    },
    {
      "id": "ana",
      "name": "Ana Bell",
      "phone": "+1 415 555 0107",
      "since": "2026-09-26",
      "orders": [],
      "notes": ""
    },
    {
      "id": "jon",
      "name": "Jon Park",
      "email": "jon.park@example.com",
      "since": "2026-11-15",
      "orders": [
        {
          "no": 317,
          "items": "Wheel class, Sunday",
          "amount": 60,
          "d": "2026-12-06",
          "state": "Paid"
        }
      ],
      "notes": "",
      "via": "shopify"
    },
    {
      "id": "lia",
      "name": "Lia Torres",
      "email": "lia.torres@example.com",
      "since": "2026-10-31",
      "orders": [
        {
          "no": 304,
          "items": "Dinner plates, set of four",
          "amount": 120,
          "d": "2026-12-01",
          "state": "Replaced"
        }
      ],
      "notes": "Two plates arrived broken. We posted new ones.",
      "via": "shopify"
    },
    {
      "id": "marta",
      "name": "Marta Silva",
      "email": "marta.silva@example.ca",
      "since": "2026-11-15",
      "orders": [],
      "notes": ""
    },
    {
      "id": "helen",
      "name": "Helen Ward",
      "email": "helen.ward@example.com",
      "since": "2026-11-23",
      "orders": [],
      "notes": ""
    },
    {
      "id": "nina",
      "name": "Nina Berg",
      "email": "nina.berg@example.com",
      "since": "2026-11-26",
      "orders": [],
      "notes": ""
    },
    {
      "id": "pierre",
      "name": "Pierre Dubois",
      "email": "pierre.dubois@example.fr",
      "since": "2026-11-27",
      "orders": [],
      "notes": "Writes in French."
    },
    {
      "id": "dave",
      "name": "Dave Oduya",
      "phone": "+1 415 555 0190",
      "since": "2026-12-03",
      "orders": [],
      "notes": ""
    },
    {
      "id": "david",
      "name": "David Lowe",
      "email": "david.lowe@example.com",
      "since": "2026-12-05",
      "orders": [],
      "notes": ""
    },
    {
      "id": "rosa",
      "name": "Rosa Diaz",
      "email": "rosa@example.com",
      "since": "2026-12-14",
      "orders": [],
      "notes": ""
    },
    {
      "id": "kai",
      "name": "Kai Lindqvist",
      "phone": "+1 415 555 0201",
      "since": "2026-11-04",
      "orders": [],
      "notes": ""
    },
    {
      "id": "bea",
      "name": "Bea Okafor",
      "email": "bea@example.com",
      "since": "2026-09-25",
      "orders": [],
      "notes": ""
    },
    {
      "id": "tariq",
      "name": "Tariq Hassan",
      "phone": "+1 415 555 0203",
      "since": "2026-08-16",
      "orders": [],
      "notes": ""
    },
    {
      "id": "hugo",
      "name": "Hugo Petit",
      "email": "hugo@example.com",
      "since": "2026-07-07",
      "orders": [],
      "notes": ""
    },
    {
      "id": "sofia",
      "name": "Sofia Russo",
      "email": "sofia@example.com",
      "since": "2026-12-14",
      "orders": [],
      "notes": ""
    },
    {
      "id": "ivan",
      "name": "Ivan Petrov",
      "phone": "+1 415 555 0206",
      "since": "2026-11-04",
      "orders": [],
      "notes": ""
    },
    {
      "id": "clara",
      "name": "Clara Weiss",
      "email": "clara@example.com",
      "since": "2026-09-25",
      "orders": [],
      "notes": ""
    },
    {
      "id": "femi",
      "name": "Femi Adeyemi",
      "phone": "+1 415 555 0208",
      "since": "2026-08-16",
      "orders": [],
      "notes": ""
    },
    {
      "id": "lena",
      "name": "Lena Vogel",
      "email": "lena@example.com",
      "since": "2026-07-07",
      "orders": [],
      "notes": ""
    },
    {
      "id": "arjun",
      "name": "Arjun Mehta",
      "email": "arjun@example.com",
      "since": "2026-12-14",
      "orders": [],
      "notes": ""
    },
    {
      "id": "nadia",
      "name": "Nadia Haddad",
      "phone": "+1 415 555 0211",
      "since": "2026-11-04",
      "orders": [],
      "notes": ""
    },
    {
      "id": "oskar",
      "name": "Oskar Berg",
      "email": "oskar@example.com",
      "since": "2026-09-25",
      "orders": [],
      "notes": ""
    },
    {
      "id": "mei",
      "name": "Mei Chen",
      "email": "mei@example.com",
      "since": "2026-08-16",
      "orders": [],
      "notes": ""
    },
    {
      "id": "diego",
      "name": "Diego Ramos",
      "phone": "+1 415 555 0214",
      "since": "2026-07-07",
      "orders": [],
      "notes": ""
    },
    {
      "id": "elise",
      "name": "Elise Martin",
      "email": "elise@example.com",
      "since": "2026-12-14",
      "orders": [],
      "notes": ""
    },
    {
      "id": "yusuf",
      "name": "Yusuf Kaya",
      "phone": "+1 415 555 0216",
      "since": "2026-11-04",
      "orders": [],
      "notes": ""
    },
    {
      "id": "hana",
      "name": "Hana Sato",
      "email": "hana@example.com",
      "since": "2026-09-25",
      "orders": [],
      "notes": ""
    },
    {
      "id": "piotr",
      "name": "Piotr Nowak",
      "email": "piotr@example.com",
      "since": "2026-08-16",
      "orders": [],
      "notes": ""
    },
    {
      "id": "ines",
      "name": "Ines Duarte",
      "phone": "+1 415 555 0219",
      "since": "2026-07-07",
      "orders": [],
      "notes": ""
    }
  ],
  "tickets": [
    {
      "id": "T-1082",
      "c": "hannah",
      "ch": "wa",
      "subj": "Where is order 322",
      "st": "pending",
      "stAt": "2026-12-11T11:40",
      "pri": "urgent",
      "why": "Third message about one order, and she is upset",
      "tags": [
        "delivery",
        "angry"
      ],
      "who": "jo",
      "sum": "Order 322 left six days ago with no scan since. Hannah has asked three times and is upset.",
      "msgs": [
        [
          "them",
          "2026-12-11T11:10",
          "Hi, has order 322 shipped yet?"
        ],
        [
          "us",
          "2026-12-11T11:40",
          "Hi Hannah, yes, it left us on Wednesday and takes three to five days to arrive. Jo, Willow & Clay"
        ],
        [
          "them",
          "2026-12-14T16:20",
          "Still nothing here."
        ],
        [
          "them",
          "2026-12-15T08:35",
          "This is the third time I'm asking. Where is my order??"
        ]
      ],
      "esc": {
        "kind": "angry",
        "reason": "Third message about order 322 and she is upset. Shopify shows no scan since it left, so the parcel may be lost. A new platter or a refund is yours to decide.",
        "amount": 86
      },
      "via": "whatsapp"
    },
    {
      "id": "T-1087",
      "c": "ella",
      "ch": "email",
      "subj": "Wholesale order for my café",
      "st": "open",
      "pri": "normal",
      "tags": [
        "wholesale"
      ],
      "who": null,
      "sum": "A café owner asks for wholesale prices on 40 speckled mugs.",
      "msgs": [
        [
          "them",
          "2026-12-14T15:10",
          "Hello, I run a small café in Oakland and would love 40 of your speckled mugs for the counter. Do you offer wholesale prices?"
        ]
      ],
      "nod": "No saved answer or article covers wholesale prices, and your notes say nothing about them.",
      "via": "gmail"
    },
    {
      "id": "T-1092",
      "c": "ben",
      "ch": "email",
      "subj": "Gift card balance",
      "st": "open",
      "pri": "normal",
      "tags": [
        "gift card"
      ],
      "who": null,
      "sum": "Ben got a gift card for his birthday and asks how to see what is left on it.",
      "msgs": [
        [
          "them",
          "2026-12-15T09:30",
          "Hi, I got a Willow & Clay gift card for my birthday. How do I check what's left on it?"
        ]
      ],
      "draft": {
        "text": "Hi Ben, happy belated birthday. Your balance shows at checkout when you enter the card code. You can also reply with the code and I will look it up for you.\n\nJo, Willow & Clay",
        "src": "k:gift-cards",
        "notes": "The article was due for review 5 days ago. Check it still matches how cards work.",
        "round": "13:00"
      },
      "via": "gmail"
    },
    {
      "id": "T-1099",
      "c": "dan",
      "ch": "email",
      "subj": "Missed class",
      "st": "open",
      "pri": "normal",
      "tags": [
        "refund",
        "classes"
      ],
      "who": "jo",
      "sum": "Dan missed last Saturday's beginners class because of work and asks for his $45 back.",
      "msgs": [
        [
          "them",
          "2026-12-15T13:30",
          "I missed Saturday's class because of work. I'd like a refund please."
        ]
      ],
      "esc": {
        "kind": "refund",
        "reason": "Asks for money back for a class he missed. Your notes say refunds are always your call.",
        "amount": 45
      },
      "via": "gmail"
    },
    {
      "id": "T-1100",
      "c": "nora",
      "ch": "wa",
      "subj": "When will order 318 arrive",
      "st": "open",
      "pri": "normal",
      "tags": [
        "delivery"
      ],
      "who": null,
      "sum": "Nora asks when her two mugs, order 318, will arrive.",
      "msgs": [
        [
          "them",
          "2026-12-15T13:45",
          "Hi, I ordered two mugs last week, order 318. When will they arrive?"
        ]
      ],
      "draft": {
        "text": "Hi Nora, order 318 left us yesterday. It should arrive in three to five days. Tracking: RM4471.\n\nJo, Willow & Clay",
        "src": "o:318",
        "via": "a:delivery-times",
        "notes": "Tracking number and ship day from Shopify. Delivery days from the saved answer Delivery times.",
        "round": "17:00"
      },
      "via": "whatsapp"
    },
    {
      "id": "T-1102",
      "c": "paul",
      "ch": "email",
      "subj": "Saturday class",
      "st": "open",
      "pri": "normal",
      "tags": [
        "booking"
      ],
      "who": "sam",
      "sum": "Paul wants to move this Saturday's wheel class to the week after.",
      "msgs": [
        [
          "them",
          "2026-12-15T14:40",
          "Can I move my Saturday wheel class to the following week?"
        ]
      ],
      "draft": {
        "text": "Hi Paul, no problem. There is a place in the wheel class on Saturday the 26th. Shall I move you there?\n\nJo, Willow & Clay",
        "src": "f:Class bookings sheet",
        "via": "a:booking-change",
        "notes": "Two places left on the 26th in the bookings sheet. Nothing moves until he says yes.",
        "round": "17:00"
      },
      "via": "gmail"
    },
    {
      "id": "T-1103",
      "c": "priya",
      "ch": "email",
      "subj": "Cancel order 325",
      "st": "open",
      "pri": "normal",
      "tags": [
        "cancellation"
      ],
      "who": "jo",
      "sum": "Priya ordered the wrong colour and asks to cancel order 325. It has not shipped.",
      "msgs": [
        [
          "them",
          "2026-12-15T15:05",
          "Please cancel order 325, I ordered the wrong colour. Sorry!"
        ]
      ],
      "esc": {
        "kind": "cancel",
        "reason": "Asks to cancel order 325. It has not shipped, so it can still be stopped. Cancelling and refunding are yours.",
        "amount": 64
      },
      "via": "gmail"
    },
    {
      "id": "T-1104",
      "c": "mina",
      "ch": "wa",
      "subj": "Beginners class price",
      "st": "open",
      "pri": "normal",
      "tags": [
        "classes"
      ],
      "who": null,
      "sum": "Mina asks what the beginners class costs and what to bring.",
      "msgs": [
        [
          "them",
          "2026-12-15T15:30",
          "How much is the beginners class and what should I bring?"
        ]
      ],
      "draft": {
        "text": "Hi Mina, the beginners class is $45 and clay, tools and firing are included. Just wear clothes that can get dusty.\n\nJo, Willow & Clay",
        "src": "a:class-prices",
        "notes": "What to wear is not in the saved answer. It comes from the class page in your notes.",
        "round": "17:00"
      },
      "via": "whatsapp"
    },
    {
      "id": "T-1105",
      "c": "zoe",
      "ch": "email",
      "subj": "Glaze on order 327",
      "st": "open",
      "pri": "normal",
      "tags": [
        "glaze"
      ],
      "who": null,
      "dup": "Her WhatsApp message at 15:58 asked the same thing, so it was merged into this ticket.",
      "sum": "Zoe's mug from order 327 is darker blue than the photo. She asked by email and on WhatsApp.",
      "msgs": [
        [
          "them",
          "2026-12-15T15:50",
          "Hi, my mug from order 327 is much darker blue than the photo. Is that normal?"
        ],
        [
          "them",
          "2026-12-15T15:58",
          "Sent you an email about my mug too, just in case!",
          {
            "ch": "wa"
          }
        ],
        [
          "note",
          "2026-12-15T17:00",
          "Merged her WhatsApp message into this ticket. Same question as her email.",
          {
            "by": "cm"
          }
        ]
      ],
      "draft": {
        "text": "Hi Zoe, yes, that is normal. Every firing comes out a little different, so no two mugs match the photo exactly. If you would like to swap it, tell me and I will see what I can do.\n\nJo, Willow & Clay",
        "src": "k:glaze-colours",
        "notes": "The last line offers to look, not to swap. Change it if you do swap for colour.",
        "round": "17:00"
      },
      "via": "gmail"
    },
    {
      "id": "T-1106",
      "c": "greg",
      "ch": "email",
      "subj": "Chipped bowl",
      "st": "open",
      "pri": "normal",
      "tags": [
        "damaged"
      ],
      "who": null,
      "sum": "Greg's serving bowl from order 311 arrived with a chip on the rim.",
      "msgs": [
        [
          "them",
          "2026-12-15T16:05",
          "The bowl arrived with a chip on the rim. Quite disappointed."
        ]
      ],
      "draft": {
        "text": "Hi Greg, I am sorry it arrived like that. Send me a photo of the chip and we will post you a new bowl at no cost to you.\n\nJo, Willow & Clay",
        "src": "a:damaged-in-the-post",
        "notes": "A new piece is your saved policy, so this is not a new promise. Order 311, delivered Saturday.",
        "round": "17:00"
      },
      "via": "gmail"
    },
    {
      "id": "T-1107",
      "c": "marco",
      "ch": "email",
      "subj": "Spedizione in Italia?",
      "st": "open",
      "pri": "normal",
      "tags": [
        "shipping abroad"
      ],
      "who": null,
      "lang": "Italian",
      "sum": "Marco asks in Italian whether we ship to Italy and what two mugs cost to send.",
      "msgs": [
        [
          "them",
          "2026-12-15T16:15",
          "Buongiorno, spedite anche in Italia? Quanto costa la spedizione per due tazze?",
          {
            "en": "Hello, do you also ship to Italy? How much is shipping for two mugs?"
          }
        ]
      ],
      "draft": {
        "text": "Buongiorno Marco, sì, spediamo in Italia. Per due tazze la spedizione costa 24 dollari e arriva in 7 a 12 giorni lavorativi.\n\nJo, Willow & Clay",
        "en": "Hello Marco, yes, we ship to Italy. For two mugs shipping costs $24 and arrives in 7 to 12 working days.",
        "src": "k:shipping-abroad",
        "notes": "Written in Italian because he wrote in Italian. The English is under it.",
        "round": "17:00"
      },
      "via": "gmail"
    },
    {
      "id": "T-1108",
      "c": "chloe",
      "ch": "email",
      "subj": "Gift voucher for a wheel class",
      "st": "open",
      "pri": "urgent",
      "why": "VIP customer",
      "tags": [
        "gift voucher"
      ],
      "who": "jo",
      "sum": "Chloe wants a wheel class voucher for her sister's birthday on Friday.",
      "msgs": [
        [
          "them",
          "2026-12-15T16:30",
          "Hi Jo! Could I buy a wheel class voucher for my sister? Her birthday is Friday."
        ]
      ],
      "draft": {
        "text": "Hi Chloe, lovely idea. A wheel class voucher is $60 and I can email it to you today as a printable card. Shall I send the payment link?\n\nJo, Willow & Clay",
        "src": "a:gift-vouchers",
        "via": "a:class-prices",
        "notes": "She needs it by Friday. The $60 comes from Class prices.",
        "round": "17:00"
      },
      "via": "gmail"
    },
    {
      "id": "T-1109",
      "c": "ava",
      "ch": "wa",
      "subj": "Open on Sunday?",
      "st": "open",
      "pri": "low",
      "tags": [
        "hours"
      ],
      "who": null,
      "sum": "Ava asks if the studio is open on Sunday.",
      "msgs": [
        [
          "them",
          "2026-12-15T16:40",
          "Are you open on Sunday?"
        ]
      ],
      "draft": {
        "text": "Hi Ava, yes. We are open on Sunday from 10 to 4.\n\nJo, Willow & Clay",
        "src": "a:opening-hours",
        "notes": "",
        "round": "17:00"
      },
      "via": "whatsapp"
    },
    {
      "id": "T-1110",
      "c": "fatima",
      "ch": "wa",
      "subj": "Dishwasher safe?",
      "st": "open",
      "pri": "low",
      "tags": [
        "care"
      ],
      "who": null,
      "sum": "Fatima asks if the mugs can go in the dishwasher.",
      "msgs": [
        [
          "them",
          "2026-12-15T16:50",
          "Are your mugs dishwasher safe?"
        ]
      ],
      "draft": {
        "text": "Hi Fatima, yes, all our mugs are dishwasher and microwave safe. Hand washing keeps the glaze bright for longer.\n\nJo, Willow & Clay",
        "src": "k:care",
        "notes": "",
        "round": "17:00"
      },
      "via": "whatsapp"
    },
    {
      "id": "T-1081",
      "c": "ruth",
      "ch": "wa",
      "subj": "Cracked vase",
      "st": "pending",
      "stAt": "2026-12-11T10:50",
      "pri": "normal",
      "tags": [
        "damaged"
      ],
      "who": "jo",
      "sum": "Ruth's vase from order 305 has a crack. We asked for a photo four days ago and have not heard back.",
      "msgs": [
        [
          "them",
          "2026-12-11T10:20",
          "The vase I bought has a crack near the base."
        ],
        [
          "us",
          "2026-12-11T10:50",
          "Hi Ruth, I am sorry to hear that. Could you send me a photo of the crack so I can see it? Jo, Willow & Clay"
        ]
      ],
      "draft": {
        "nudge": true,
        "text": "Hi Ruth, just checking in. When you have a moment, send me a photo of the crack and I will sort out the next step.\n\nJo, Willow & Clay",
        "src": "n:Reply round, quiet 3 days",
        "notes": "One nudge only. If she stays quiet, the ticket closes on its own in 7 days.",
        "round": "09:00"
      },
      "via": "whatsapp"
    },
    {
      "id": "T-1086",
      "c": "omar",
      "ch": "email",
      "subj": "Wheel class date",
      "st": "pending",
      "stAt": "2026-12-14T13:20",
      "pri": "normal",
      "tags": [
        "booking"
      ],
      "who": "sam",
      "sum": "Omar wants a wheel class. We offered two Saturdays and wait for his pick.",
      "msgs": [
        [
          "them",
          "2026-12-14T11:00",
          "I'd like to book the wheel class, which Saturdays are free?"
        ],
        [
          "us",
          "2026-12-14T13:20",
          "Hi Omar, there are places on the 19th and the 26th. Which would you like? Jo, Willow & Clay",
          {
            "by": "sam"
          }
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1080",
      "c": "leo",
      "ch": "email",
      "subj": "Custom order: six dark green plates",
      "st": "hold",
      "stAt": "2026-12-10T16:00",
      "pri": "normal",
      "tags": [
        "custom order"
      ],
      "who": "jo",
      "sum": "Leo wants six dark green plates made to order. Jo is waiting for a kiln slot before giving a price.",
      "msgs": [
        [
          "them",
          "2026-12-10T14:00",
          "Could you make a set of six plates in dark green?"
        ],
        [
          "us",
          "2026-12-10T16:00",
          "Hi Leo, we would love to. Let me check the kiln schedule and come back to you with a price. Jo, Willow & Clay"
        ],
        [
          "note",
          "2026-12-11T09:30",
          "Asked Sam for a kiln slot. Price after that.",
          {
            "by": "jo"
          }
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1083",
      "c": "grace",
      "ch": "email",
      "subj": "Speckled mugs back in stock?",
      "st": "hold",
      "stAt": "2026-12-12T12:30",
      "pri": "low",
      "tags": [
        "stock"
      ],
      "who": "jo",
      "snooze": "2026-12-17",
      "sum": "Grace wants to know when the speckled mugs are back. Jo promised to tell her when the batch is online.",
      "msgs": [
        [
          "them",
          "2026-12-12T12:00",
          "Will the speckled mugs be back before Christmas?"
        ],
        [
          "us",
          "2026-12-12T12:30",
          "Hi Grace, yes, a new batch comes out of the kiln this week. I will tell you as soon as they are online. Jo, Willow & Clay"
        ],
        [
          "note",
          "2026-12-12T12:40",
          "Snoozed until Thursday, when the batch is out.",
          {
            "by": "jo"
          }
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1088",
      "c": "lucy",
      "ch": "email",
      "subj": "New address for order 330",
      "st": "closed",
      "stAt": "2026-12-15T09:40",
      "pri": "normal",
      "tags": [
        "address"
      ],
      "who": "jo",
      "fromSrc": "o:330",
      "msgs": [
        [
          "them",
          "2026-12-15T08:10",
          "I moved, can you send order 330 to 22 Elm St instead?"
        ],
        [
          "us",
          "2026-12-15T09:40",
          "Hi Lucy, done. Order 330 goes to 22 Elm St. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1089",
      "c": "raj",
      "ch": "wa",
      "subj": "Parking",
      "st": "closed",
      "stAt": "2026-12-15T09:45",
      "pri": "low",
      "tags": [
        "parking"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "msgs": [
        [
          "them",
          "2026-12-15T08:40",
          "Is there parking near the studio?"
        ],
        [
          "us",
          "2026-12-15T09:45",
          "Hi Raj, yes, there is free street parking on Mill Road. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1090",
      "c": "iris",
      "ch": "wa",
      "subj": "Open late today?",
      "st": "closed",
      "stAt": "2026-12-15T10:00",
      "pri": "low",
      "tags": [
        "hours"
      ],
      "who": "jo",
      "fromSrc": "a:opening-hours",
      "rating": {
        "score": "good",
        "at": "2026-12-15T11:40",
        "text": "Quick answer, thanks"
      },
      "msgs": [
        [
          "them",
          "2026-12-15T09:05",
          "Are you open late today?"
        ],
        [
          "us",
          "2026-12-15T10:00",
          "Hi Iris, we are open until 6 today. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1091",
      "c": "tom",
      "ch": "email",
      "subj": "Has order 309 shipped?",
      "st": "closed",
      "stAt": "2026-12-15T10:05",
      "pri": "normal",
      "tags": [
        "delivery"
      ],
      "who": "jo",
      "fromSrc": "a:delivery-times",
      "msgs": [
        [
          "them",
          "2026-12-15T09:15",
          "Has my order shipped?"
        ],
        [
          "us",
          "2026-12-15T10:05",
          "Hi Tom, yes, order 309 left us this morning. It takes three to five days to arrive. Tracking: RM4502. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1093",
      "c": "kim",
      "ch": "wa",
      "subj": "Got my parcel",
      "st": "closed",
      "stAt": "2026-12-15T10:30",
      "pri": "low",
      "tags": [
        "thanks"
      ],
      "who": "jo",
      "msgs": [
        [
          "them",
          "2026-12-15T10:20",
          "Got my parcel, thank you!"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1094",
      "c": "sara",
      "ch": "wa",
      "subj": "Wheel class price",
      "st": "closed",
      "stAt": "2026-12-15T11:20",
      "pri": "normal",
      "tags": [
        "classes"
      ],
      "who": "jo",
      "fromSrc": "a:class-prices",
      "rating": {
        "score": "good",
        "at": "2026-12-15T11:30",
        "text": "Perfect, thanks Jo!"
      },
      "msgs": [
        [
          "them",
          "2026-12-15T10:45",
          "How much is the wheel class?"
        ],
        [
          "us",
          "2026-12-15T11:10",
          "Hi Sara, the wheel class is $60 and everything is included. Jo, Willow & Clay"
        ],
        [
          "them",
          "2026-12-15T11:15",
          "Perfect, thanks Jo!"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1095",
      "c": "noah",
      "ch": "email",
      "subj": "Return address",
      "st": "closed",
      "stAt": "2026-12-15T12:40",
      "pri": "normal",
      "tags": [
        "returns"
      ],
      "who": "jo",
      "fromSrc": "a:return-address",
      "msgs": [
        [
          "them",
          "2026-12-15T11:30",
          "Where do I send a return?"
        ],
        [
          "us",
          "2026-12-15T12:40",
          "Hi Noah, send returns within 30 days to Willow & Clay, 14 Mill Road, Oakland CA 94607. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1096",
      "c": "emma",
      "ch": "email",
      "subj": "Return label",
      "st": "closed",
      "stAt": "2026-12-15T13:15",
      "pri": "normal",
      "tags": [
        "returns"
      ],
      "who": "jo",
      "fromSrc": "a:return-address",
      "msgs": [
        [
          "them",
          "2026-12-15T11:50",
          "Do you send a return label for the fruit bowl?"
        ],
        [
          "us",
          "2026-12-15T13:15",
          "Hi Emma, we do not send labels, but returns go to Willow & Clay, 14 Mill Road, Oakland CA 94607 within 30 days. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1097",
      "c": "maya",
      "ch": "wa",
      "subj": "Sunday booking",
      "st": "closed",
      "stAt": "2026-12-15T13:20",
      "pri": "normal",
      "tags": [
        "booking"
      ],
      "who": "sam",
      "fromSrc": "f:Class bookings sheet",
      "msgs": [
        [
          "them",
          "2026-12-15T12:10",
          "Is there still room in Sunday's class?"
        ],
        [
          "us",
          "2026-12-15T13:20",
          "Hi Maya, yes, one place left. You are booked in. Sam, Willow & Clay",
          {
            "by": "sam"
          }
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1098",
      "c": "owen",
      "ch": "email",
      "subj": "Gift wrap",
      "st": "closed",
      "stAt": "2026-12-15T14:00",
      "pri": "low",
      "tags": [
        "gift"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "msgs": [
        [
          "them",
          "2026-12-15T12:30",
          "Can you gift wrap order 331?"
        ],
        [
          "us",
          "2026-12-15T14:00",
          "Hi Owen, yes, it goes out wrapped with a card. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1101",
      "c": "julia",
      "ch": "wa",
      "subj": "Late opening Thursday",
      "st": "closed",
      "stAt": "2026-12-15T14:30",
      "pri": "low",
      "tags": [
        "hours"
      ],
      "who": "jo",
      "fromSrc": "a:opening-hours",
      "msgs": [
        [
          "them",
          "2026-12-15T14:10",
          "Are you open late on Thursday for Christmas?"
        ],
        [
          "us",
          "2026-12-15T14:30",
          "Hi Julia, we are open 10 to 6 on Thursday. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1084",
      "c": "ana",
      "ch": "wa",
      "subj": "Open tomorrow?",
      "st": "closed",
      "stAt": "2026-12-14T10:00",
      "pri": "low",
      "tags": [
        "hours"
      ],
      "who": "jo",
      "fromSrc": "a:opening-hours",
      "survey": "draft",
      "msgs": [
        [
          "them",
          "2026-12-14T09:30",
          "Open tomorrow?"
        ],
        [
          "us",
          "2026-12-14T10:00",
          "Hi Ana, yes, we are open tomorrow from 10 to 6. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1085",
      "c": "jon",
      "ch": "email",
      "subj": "Move to Sunday's class",
      "st": "closed",
      "stAt": "2026-12-14T12:00",
      "pri": "normal",
      "tags": [
        "booking"
      ],
      "who": "sam",
      "fromSrc": "a:booking-change",
      "survey": "draft",
      "msgs": [
        [
          "them",
          "2026-12-14T10:30",
          "Can I move to Sunday's class?"
        ],
        [
          "us",
          "2026-12-14T12:00",
          "Hi Jon, yes, you are in Sunday's class now. Sam, Willow & Clay",
          {
            "by": "sam"
          }
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1078",
      "c": "lia",
      "ch": "email",
      "subj": "Two plates broken",
      "st": "closed",
      "stAt": "2026-12-12T10:00",
      "pri": "normal",
      "tags": [
        "damaged"
      ],
      "who": "jo",
      "fromSrc": "a:damaged-in-the-post",
      "rating": {
        "score": "good",
        "at": "2026-12-12T15:20",
        "text": "Replacement came fast, thank you"
      },
      "msgs": [
        [
          "them",
          "2026-12-09T10:00",
          "Two of the plates arrived broken."
        ],
        [
          "us",
          "2026-12-09T10:40",
          "Hi Lia, I am sorry it arrived like that. Send me a photo and we will post you new ones at no cost to you. Jo, Willow & Clay"
        ],
        [
          "them",
          "2026-12-09T11:30",
          "Here you go, photo attached."
        ],
        [
          "us",
          "2026-12-09T12:20",
          "Thank you. Two new plates go out today. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1073",
      "c": "david",
      "ch": "email",
      "subj": "Bowl darker than the photo",
      "st": "closed",
      "stAt": "2026-12-05T10:00",
      "pri": "low",
      "tags": [
        "glaze"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "rating": {
        "score": "okay",
        "at": "2026-12-05T23:20",
        "text": "Fine, would have liked a warning"
      },
      "msgs": [
        [
          "them",
          "2026-12-05T06:40",
          "The bowl is a lot darker than on the website."
        ],
        [
          "us",
          "2026-12-05T10:00",
          "Hi David, every firing is a little different, so the colour varies. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1066",
      "c": "dave",
      "ch": "wa",
      "subj": "Microwave safe?",
      "st": "closed",
      "stAt": "2026-12-03T09:40",
      "pri": "low",
      "tags": [
        "care"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "msgs": [
        [
          "them",
          "2026-12-03T08:00",
          "Can the mugs go in the microwave?"
        ],
        [
          "us",
          "2026-12-03T09:40",
          "Hi Dave, yes, mugs, bowls and plates are microwave safe. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1061",
      "c": "nora",
      "ch": "wa",
      "subj": "Mugs as a pair?",
      "st": "closed",
      "stAt": "2026-12-07T00:20",
      "pri": "low",
      "tags": [
        "product"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "rating": {
        "score": "good",
        "at": "2026-12-07T08:40",
        "text": ""
      },
      "msgs": [
        [
          "them",
          "2026-12-07T00:00",
          "Do the speckled mugs come as a pair?"
        ],
        [
          "us",
          "2026-12-07T00:20",
          "Hi Nora, yes, and a pair is $38. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1052",
      "c": "pierre",
      "ch": "email",
      "subj": "Livraison en France",
      "st": "closed",
      "stAt": "2026-11-27T08:40",
      "pri": "normal",
      "tags": [
        "shipping abroad"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "msgs": [
        [
          "them",
          "2026-11-27T05:20",
          "Bonjour, livrez-vous en France ?",
          {
            "en": "Hello, do you deliver to France?"
          }
        ],
        [
          "us",
          "2026-11-27T08:40",
          "Bonjour Pierre, oui, nous livrons en France en 7 à 12 jours. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1050",
      "c": "nina",
      "ch": "email",
      "subj": "Glaze looks different",
      "st": "closed",
      "stAt": "2026-11-26T04:20",
      "pri": "low",
      "tags": [
        "glaze"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "msgs": [
        [
          "them",
          "2026-11-26T01:00",
          "My green vase is more blue than green. Is that right?"
        ],
        [
          "us",
          "2026-11-26T04:20",
          "Hi Nina, yes, the glaze changes in each firing. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1044",
      "c": "helen",
      "ch": "email",
      "subj": "Oven safe?",
      "st": "closed",
      "stAt": "2026-11-23T03:00",
      "pri": "low",
      "tags": [
        "care"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "msgs": [
        [
          "them",
          "2026-11-22T23:40",
          "Are your bowls oven safe?"
        ],
        [
          "us",
          "2026-11-23T03:00",
          "Hi Helen, they are dishwasher and microwave safe, but not for the oven. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1040",
      "c": "chloe",
      "ch": "email",
      "subj": "Class voucher",
      "st": "closed",
      "stAt": "2026-11-21T04:20",
      "pri": "urgent",
      "tags": [
        "gift voucher"
      ],
      "who": "jo",
      "fromSrc": "a:gift-vouchers",
      "rating": {
        "score": "good",
        "at": "2026-11-21T09:20",
        "text": "You are the best"
      },
      "msgs": [
        [
          "them",
          "2026-11-21T01:00",
          "Could I get a voucher for the wheel class?"
        ],
        [
          "us",
          "2026-11-21T04:20",
          "Hi Chloe, of course, here it is as a printable card. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1031",
      "c": "marta",
      "ch": "email",
      "subj": "Shipping to Canada?",
      "st": "closed",
      "stAt": "2026-11-15T03:20",
      "pri": "normal",
      "tags": [
        "shipping abroad"
      ],
      "who": "jo",
      "fromSrc": "typed",
      "msgs": [
        [
          "them",
          "2026-11-15T00:00",
          "Do you ship to Canada?"
        ],
        [
          "us",
          "2026-11-15T03:20",
          "Hi Marta, yes, it takes 7 to 12 working days. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1111",
      "c": "rosa",
      "ch": "email",
      "subj": "Do you ship to Canada?",
      "st": "closed",
      "stAt": "2026-12-14T09:20",
      "pri": "low",
      "tags": [
        "shipping"
      ],
      "who": "jo",
      "fromSrc": "a:delivery-times",
      "msgs": [
        [
          "them",
          "2026-12-14T09:05",
          "Do you ship to Canada? Thinking of the speckled mugs."
        ],
        [
          "us",
          "2026-12-14T09:20",
          "Hi Rosa, yes, we ship to Canada. It takes 6 to 9 working days. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1112",
      "c": "kai",
      "ch": "wa",
      "subj": "Saturday class times",
      "st": "closed",
      "stAt": "2026-12-14T10:01",
      "pri": "normal",
      "tags": [
        "classes"
      ],
      "who": "jo",
      "fromSrc": "a:class-prices",
      "msgs": [
        [
          "them",
          "2026-12-14T09:29",
          "What time is the Saturday wheel class?"
        ],
        [
          "us",
          "2026-12-14T10:01",
          "Hi Kai, the Saturday wheel class runs 10 to 1, $65 with clay and firing. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1113",
      "c": "bea",
      "ch": "email",
      "subj": "Gift voucher for my sister",
      "st": "closed",
      "stAt": "2026-12-14T10:42",
      "pri": "normal",
      "tags": [
        "gift"
      ],
      "who": "sam",
      "fromSrc": "a:gift-vouchers",
      "msgs": [
        [
          "them",
          "2026-12-14T09:53",
          "Can I buy a voucher for a class as a gift?"
        ],
        [
          "us",
          "2026-12-14T10:42",
          "Hi Bea, yes. Vouchers come by email the same day and last a year. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1114",
      "c": "tariq",
      "ch": "wa",
      "subj": "Open on Monday?",
      "st": "closed",
      "stAt": "2026-12-14T11:23",
      "pri": "normal",
      "tags": [
        "hours"
      ],
      "who": "jo",
      "fromSrc": "a:opening-hours",
      "msgs": [
        [
          "them",
          "2026-12-14T10:17",
          "Are you open today?"
        ],
        [
          "us",
          "2026-12-14T11:23",
          "Hi Tariq, yes, open until 6 today. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1115",
      "c": "hugo",
      "ch": "email",
      "subj": "Dishwasher safe?",
      "st": "closed",
      "stAt": "2026-12-14T11:08",
      "pri": "low",
      "tags": [
        "care"
      ],
      "who": "jo",
      "fromSrc": "a:delivery-times",
      "msgs": [
        [
          "them",
          "2026-12-14T10:41",
          "Are the stoneware bowls dishwasher safe?"
        ],
        [
          "us",
          "2026-12-14T11:08",
          "Hi Hugo, yes, all our stoneware is dishwasher and microwave safe. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1116",
      "c": "sofia",
      "ch": "email",
      "subj": "Where is order 327",
      "st": "closed",
      "stAt": "2026-12-14T11:49",
      "pri": "normal",
      "tags": [
        "delivery"
      ],
      "who": "sam",
      "fromSrc": "a:delivery-times",
      "msgs": [
        [
          "them",
          "2026-12-14T11:05",
          "My order 327 has not come yet."
        ],
        [
          "us",
          "2026-12-14T11:49",
          "Hi Sofia, order 327 left Friday and arrives Wednesday. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1117",
      "c": "ivan",
      "ch": "wa",
      "subj": "Change my class date",
      "st": "closed",
      "stAt": "2026-12-14T12:30",
      "pri": "normal",
      "tags": [
        "classes"
      ],
      "who": "jo",
      "fromSrc": "a:booking-change",
      "msgs": [
        [
          "them",
          "2026-12-14T11:29",
          "Can I move my class to next week?"
        ],
        [
          "us",
          "2026-12-14T12:30",
          "Hi Ivan, done. You are in next Saturday's class instead. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1118",
      "c": "clara",
      "ch": "email",
      "subj": "Return a vase",
      "st": "closed",
      "stAt": "2026-12-14T12:15",
      "pri": "normal",
      "tags": [
        "returns"
      ],
      "who": "jo",
      "fromSrc": "a:return-address",
      "msgs": [
        [
          "them",
          "2026-12-14T11:53",
          "The vase is too big for the shelf. Can I send it back?"
        ],
        [
          "us",
          "2026-12-14T12:15",
          "Hi Clara, of course. Send it within 30 days to our studio address on the website. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1119",
      "c": "femi",
      "ch": "wa",
      "subj": "Price of a private class",
      "st": "closed",
      "stAt": "2026-12-14T12:56",
      "pri": "low",
      "tags": [
        "classes"
      ],
      "who": "sam",
      "fromSrc": "a:class-prices",
      "msgs": [
        [
          "them",
          "2026-12-14T12:17",
          "How much is a private class for two?"
        ],
        [
          "us",
          "2026-12-14T12:56",
          "Hi Femi, a private class for two is $160 for two hours. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1120",
      "c": "lena",
      "ch": "email",
      "subj": "Glaze colours in stock",
      "st": "closed",
      "stAt": "2026-12-14T13:37",
      "pri": "normal",
      "tags": [
        "glaze"
      ],
      "who": "jo",
      "fromSrc": "a:delivery-times",
      "msgs": [
        [
          "them",
          "2026-12-14T12:41",
          "Is the sage glaze mug back in stock?"
        ],
        [
          "us",
          "2026-12-14T13:37",
          "Hi Lena, yes, the sage mugs are back and ship within 2 days. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1121",
      "c": "arjun",
      "ch": "email",
      "subj": "Wedding order",
      "st": "closed",
      "stAt": "2026-12-14T13:22",
      "pri": "normal",
      "tags": [
        "wholesale"
      ],
      "who": "jo",
      "fromSrc": "a:opening-hours",
      "msgs": [
        [
          "them",
          "2026-12-14T13:05",
          "Could we visit the studio to talk about a wedding order?"
        ],
        [
          "us",
          "2026-12-14T13:22",
          "Hi Arjun, come any weekday from 10 to 6. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1122",
      "c": "nadia",
      "ch": "wa",
      "subj": "Parking near the studio",
      "st": "closed",
      "stAt": "2026-12-14T14:03",
      "pri": "normal",
      "tags": [
        "hours"
      ],
      "who": "sam",
      "fromSrc": "a:opening-hours",
      "msgs": [
        [
          "them",
          "2026-12-14T13:29",
          "Is there parking near you?"
        ],
        [
          "us",
          "2026-12-14T14:03",
          "Hi Nadia, yes, free parking on Elm St behind the studio. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1123",
      "c": "oskar",
      "ch": "email",
      "subj": "Plate arrived cracked",
      "st": "closed",
      "stAt": "2026-12-14T15:28",
      "pri": "urgent",
      "tags": [
        "damaged"
      ],
      "who": "jo",
      "fromSrc": "a:damaged-in-the-post",
      "msgs": [
        [
          "them",
          "2026-12-14T13:53",
          "One plate arrived with a crack. Photo attached."
        ],
        [
          "us",
          "2026-12-14T15:28",
          "Hi Oskar, sorry about that. A new plate goes out tomorrow, no need to send the old one back. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1124",
      "c": "mei",
      "ch": "email",
      "subj": "Kids class age",
      "st": "closed",
      "stAt": "2026-12-14T15:25",
      "pri": "normal",
      "tags": [
        "classes"
      ],
      "who": "jo",
      "fromSrc": "a:class-prices",
      "msgs": [
        [
          "them",
          "2026-12-14T14:17",
          "From what age can kids join?"
        ],
        [
          "us",
          "2026-12-14T15:25",
          "Hi Mei, kids from 8 can join the Sunday family class. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1125",
      "c": "diego",
      "ch": "wa",
      "subj": "Tracking number",
      "st": "closed",
      "stAt": "2026-12-14T15:10",
      "pri": "normal",
      "tags": [
        "delivery"
      ],
      "who": "sam",
      "fromSrc": "a:delivery-times",
      "msgs": [
        [
          "them",
          "2026-12-14T14:41",
          "Can you send my tracking number?"
        ],
        [
          "us",
          "2026-12-14T15:10",
          "Hi Diego, your parcel is with UPS and arrives Thursday. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1126",
      "c": "elise",
      "ch": "email",
      "subj": "Voucher not received",
      "st": "closed",
      "stAt": "2026-12-14T15:51",
      "pri": "normal",
      "tags": [
        "gift"
      ],
      "who": "jo",
      "fromSrc": "a:gift-vouchers",
      "msgs": [
        [
          "them",
          "2026-12-14T15:05",
          "I paid for a voucher but did not get the email."
        ],
        [
          "us",
          "2026-12-14T15:51",
          "Hi Elise, sent again just now. Check your spam folder too. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1127",
      "c": "yusuf",
      "ch": "wa",
      "subj": "Open late on Thursday?",
      "st": "closed",
      "stAt": "2026-12-14T16:32",
      "pri": "low",
      "tags": [
        "hours"
      ],
      "who": "jo",
      "fromSrc": "a:opening-hours",
      "msgs": [
        [
          "them",
          "2026-12-14T15:29",
          "Open late on Thursday?"
        ],
        [
          "us",
          "2026-12-14T16:32",
          "Hi Yusuf, Thursday we close at 6 like every weekday. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    },
    {
      "id": "T-1128",
      "c": "hana",
      "ch": "email",
      "subj": "Gift wrap",
      "st": "closed",
      "stAt": "2026-12-14T16:17",
      "pri": "normal",
      "tags": [
        "gift"
      ],
      "who": "sam",
      "fromSrc": "a:gift-vouchers",
      "msgs": [
        [
          "them",
          "2026-12-14T15:53",
          "Can you gift wrap the bowl set?"
        ],
        [
          "us",
          "2026-12-14T16:17",
          "Hi Hana, yes, gift wrap is free. Add a note at checkout. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1129",
      "c": "piotr",
      "ch": "email",
      "subj": "Class cancelled?",
      "st": "closed",
      "stAt": "2026-12-14T16:58",
      "pri": "normal",
      "tags": [
        "classes"
      ],
      "who": "jo",
      "fromSrc": "a:booking-change",
      "msgs": [
        [
          "them",
          "2026-12-14T16:17",
          "Is tonight's class still on with the storm?"
        ],
        [
          "us",
          "2026-12-14T16:58",
          "Hi Piotr, yes, the class is on tonight. Jo, Willow & Clay"
        ]
      ],
      "via": "gmail"
    },
    {
      "id": "T-1130",
      "c": "ines",
      "ch": "wa",
      "subj": "Bigger mug size",
      "st": "closed",
      "stAt": "2026-12-14T17:39",
      "pri": "normal",
      "tags": [
        "shop"
      ],
      "who": "jo",
      "fromSrc": "a:delivery-times",
      "msgs": [
        [
          "them",
          "2026-12-14T16:41",
          "Do the mugs come in a bigger size?"
        ],
        [
          "us",
          "2026-12-14T17:39",
          "Hi Ines, yes, the tall mug holds 16 oz. It is on the shop page. Jo, Willow & Clay"
        ]
      ],
      "via": "whatsapp"
    }
  ],
  "anchor": "2026-12-15",
  "roundAt": "2026-12-15T17:00"
};
