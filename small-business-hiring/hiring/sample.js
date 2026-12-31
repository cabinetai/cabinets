/* The example: Lakeside Auto Repair, a made-up garage with three open jobs. Every person, address and link in it is
   invented. It is shown until this cabinet holds the person's own jobs, moved so that its Tuesday is this week's
   (server/core.js, thisWeek), in the shape hiring/data/latest.json has. The helper reads this file too. */
window.HIRING_SAMPLE = {
 "schema": 4,
 "sample": true,
 "today": "2027-01-12",
 "business": "Lakeside Auto Repair",
 "name": "Dana",
 "mail": "jobs@lakesideauto.example",
 "connected": [
  "gmail",
  "google-calendar",
  "google-drive"
 ],
 "hours": {
  "from": "09:00",
  "to": "17:00",
  "mins": 45
 },
 "calendar": {
  "read": "2027-01-12T08:00",
  "busy": [
   {
    "start": "2027-01-12T09:00",
    "end": "2027-01-12T09:45"
   },
   {
    "start": "2027-01-12T10:00",
    "end": "2027-01-12T10:45"
   },
   {
    "start": "2027-01-12T11:00",
    "end": "2027-01-12T11:45"
   },
   {
    "start": "2027-01-12T13:00",
    "end": "2027-01-12T13:45"
   },
   {
    "start": "2027-01-12T15:00",
    "end": "2027-01-12T15:45"
   },
   {
    "start": "2027-01-13T10:00",
    "end": "2027-01-13T10:45"
   },
   {
    "start": "2027-01-13T12:00",
    "end": "2027-01-13T12:45"
   },
   {
    "start": "2027-01-13T14:00",
    "end": "2027-01-13T14:45"
   },
   {
    "start": "2027-01-14T09:00",
    "end": "2027-01-14T09:45"
   },
   {
    "start": "2027-01-14T11:00",
    "end": "2027-01-14T11:45"
   },
   {
    "start": "2027-01-14T14:00",
    "end": "2027-01-14T14:45"
   },
   {
    "start": "2027-01-14T15:00",
    "end": "2027-01-14T15:45"
   },
   {
    "start": "2027-01-15T10:00",
    "end": "2027-01-15T10:45"
   },
   {
    "start": "2027-01-15T13:00",
    "end": "2027-01-15T13:45"
   },
   {
    "start": "2027-01-15T14:00",
    "end": "2027-01-15T14:45"
   },
   {
    "start": "2027-01-15T16:00",
    "end": "2027-01-15T16:45"
   },
   {
    "start": "2027-01-19T09:00",
    "end": "2027-01-19T09:45"
   },
   {
    "start": "2027-01-19T10:00",
    "end": "2027-01-19T10:45"
   },
   {
    "start": "2027-01-19T11:00",
    "end": "2027-01-19T11:45"
   },
   {
    "start": "2027-01-19T13:00",
    "end": "2027-01-19T13:45"
   },
   {
    "start": "2027-01-19T15:00",
    "end": "2027-01-19T15:45"
   },
   {
    "start": "2027-01-20T10:00",
    "end": "2027-01-20T10:45"
   },
   {
    "start": "2027-01-20T12:00",
    "end": "2027-01-20T12:45"
   },
   {
    "start": "2027-01-20T14:00",
    "end": "2027-01-20T14:45"
   },
   {
    "start": "2027-01-21T09:00",
    "end": "2027-01-21T09:45"
   },
   {
    "start": "2027-01-21T11:00",
    "end": "2027-01-21T11:45"
   },
   {
    "start": "2027-01-21T14:00",
    "end": "2027-01-21T14:45"
   },
   {
    "start": "2027-01-21T15:00",
    "end": "2027-01-21T15:45"
   },
   {
    "start": "2027-01-22T10:00",
    "end": "2027-01-22T10:45"
   },
   {
    "start": "2027-01-22T13:00",
    "end": "2027-01-22T13:45"
   },
   {
    "start": "2027-01-22T14:00",
    "end": "2027-01-22T14:45"
   },
   {
    "start": "2027-01-22T16:00",
    "end": "2027-01-22T16:45"
   }
  ]
 },
 "roles": [
  {
   "id": "office-manager",
   "title": "Office manager",
   "status": "open",
   "opened": "2026-12-24",
   "by": "2027-02-01",
   "need": 1,
   "colour": "clay",
   "mustHaves": [
    {
     "id": "two-years-of-office-work",
     "text": "Two years of office work"
    },
    {
     "id": "has-sent-invoices",
     "text": "Has sent invoices"
    },
    {
     "id": "answers-phones-daily",
     "text": "Answers phones daily"
    },
    {
     "id": "weekdays-8-to-5",
     "text": "Weekdays, 8 to 5"
    },
    {
     "id": "can-start-by-february-1",
     "text": "Can start by February 1"
    }
   ],
   "mustsBy": "Dana",
   "ad": {
    "about": "We are a six bay repair shop looking for someone to run the front office: answer the phones, book cars in, write up invoices and take payments.",
    "pay": "$19 to $23 an hour",
    "hours": "Monday to Friday, 8 to 5",
    "place": "1180 Shore Road, Lakeside"
   },
   "guide": {
    "two-years-of-office-work": [
     "What do you look after on your own where you work now?"
    ],
    "has-sent-invoices": [
     "How do you send an invoice and take a payment?"
    ],
    "answers-phones-daily": [
     "How many calls do you take on a normal day?"
    ],
    "weekdays-8-to-5": [
     "Have you worked set hours like these before?"
    ],
    "can-start-by-february-1": [
     "When could you start?"
    ]
   },
   "posts": [
    {
     "id": "p1",
     "site": "indeed",
     "url": "https://www.indeed.com/viewjob?jk=4f1c08d2",
     "on": "2026-12-24",
     "until": "2027-01-23"
    },
    {
     "id": "p2",
     "site": "linkedin",
     "url": "https://www.linkedin.com/jobs/view/40718265",
     "on": "2026-12-28",
     "until": "2027-01-27"
    },
    {
     "id": "p3",
     "site": "craigslist",
     "url": "https://www.craigslist.org/ofc/d/7712904.html",
     "on": "2026-12-16",
     "until": "2027-01-14"
    },
    {
     "id": "p4",
     "site": "site",
     "url": "https://lakesideauto.example/jobs/office",
     "on": "2026-12-24"
    }
   ]
  },
  {
   "id": "service-technician",
   "title": "Service technician",
   "status": "open",
   "opened": "2026-12-10",
   "by": "2027-02-15",
   "need": 2,
   "colour": "mist",
   "mustHaves": [
    {
     "id": "two-years-on-brakes-and-suspension",
     "text": "Two years on brakes and suspension"
    },
    {
     "id": "holds-a-brake-certificate",
     "text": "Holds a brake certificate"
    },
    {
     "id": "has-own-hand-tools",
     "text": "Has own hand tools"
    },
    {
     "id": "can-start-work-at-7",
     "text": "Can start work at 7"
    },
    {
     "id": "can-start-by-february-15",
     "text": "Can start by February 15"
    }
   ],
   "mustsBy": "Dana",
   "ad": {
    "about": "We need two technicians for brakes, suspension and everyday service work in a busy six bay shop.",
    "pay": "$28 to $34 an hour",
    "hours": "Monday to Friday, 7 to 4",
    "place": "1180 Shore Road, Lakeside"
   },
   "guide": {
    "two-years-on-brakes-and-suspension": [
     "What was the last job you finished on your own?"
    ],
    "holds-a-brake-certificate": [
     "Which certificates do you hold today?"
    ],
    "has-own-hand-tools": [
     "What tools would you bring?"
    ],
    "can-start-work-at-7": [
     "How do you get to work for 7?"
    ],
    "can-start-by-february-15": [
     "When could you start?"
    ]
   },
   "posts": [
    {
     "id": "p1",
     "site": "indeed",
     "url": "https://www.indeed.com/viewjob?jk=91be77a0",
     "on": "2026-12-10",
     "until": "2027-01-31"
    },
    {
     "id": "p2",
     "site": "linkedin",
     "url": "https://www.linkedin.com/jobs/view/40633918",
     "on": "2026-12-10",
     "until": "2027-01-31"
    }
   ]
  },
  {
   "id": "weekend-shop-assistant",
   "title": "Weekend shop assistant",
   "status": "open",
   "opened": "2027-01-08",
   "by": "2027-01-30",
   "need": 1,
   "colour": "honey",
   "mustHaves": [
    {
     "id": "can-work-saturday-and-sunday",
     "text": "Can work Saturday and Sunday"
    },
    {
     "id": "has-served-customers",
     "text": "Has served customers"
    },
    {
     "id": "has-taken-card-payments",
     "text": "Has taken card payments"
    },
    {
     "id": "can-start-by-january-30",
     "text": "Can start by January 30"
    }
   ],
   "mustsBy": "Dana",
   "ad": {
    "about": "We are looking for someone friendly to look after the front shop at the weekend: serve customers, take payments and keep the shelves full.",
    "pay": "$16 an hour",
    "hours": "Saturday and Sunday, 9 to 5",
    "place": "Front shop, 1180 Shore Road"
   },
   "guide": {
    "can-work-saturday-and-sunday": [
     "Are there weekends you already know you cannot work?"
    ],
    "has-served-customers": [
     "Tell me about a customer you were glad to help."
    ],
    "has-taken-card-payments": [
     "How did you close the till at the end of the day?"
    ],
    "can-start-by-january-30": [
     "When could you start?"
    ]
   },
   "posts": [
    {
     "id": "p1",
     "site": "indeed",
     "url": "https://www.indeed.com/viewjob?jk=c20d6e15",
     "on": "2027-01-08",
     "until": "2027-01-29"
    },
    {
     "id": "p2",
     "site": "facebook",
     "url": "https://www.facebook.com/lakesideauto/posts/8841",
     "on": "2027-01-08"
    }
   ]
  }
 ],
 "candidates": [
  {
   "id": "priya-nair",
   "role": "office-manager",
   "name": "Priya Nair",
   "email": "priya.nair@mail.example",
   "phone": "555 0142",
   "now": "Office administrator at Brightway Heating",
   "applied": "2027-01-06T07:42:00",
   "from": "email",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nThank you,\nPriya Nair\n\n## CV\n\nPriya Nair\npriya.nair@mail.example, 555 0142\n\nOffice administrator at Brightway Heating\n- Run the front office for a team of nine technicians\n- Send about 60 invoices a month in QuickBooks\n- Answer the main phone line and book service calls\n- Full time, Monday to Friday\n- I could start two weeks after an offer\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "yes",
     "quote": "Run the front office for a team of nine technicians",
     "where": "cv"
    },
    "has-sent-invoices": {
     "mark": "yes",
     "quote": "Send about 60 invoices a month in QuickBooks",
     "where": "cv"
    },
    "answers-phones-daily": {
     "mark": "yes",
     "quote": "Answer the main phone line and book service calls",
     "where": "cv"
    },
    "weekdays-8-to-5": {
     "mark": "yes",
     "quote": "Full time, Monday to Friday",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "unclear",
     "quote": "I could start two weeks after an offer",
     "where": "cv"
    }
   },
   "cv": {
    "file": "example/priya-nair.pdf",
    "name": "Priya Nair resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/priya-nair",
      "label": "My references"
     }
    ]
   }
  },
  {
   "id": "elena-petrova",
   "role": "office-manager",
   "name": "Elena Petrova",
   "email": "elena.petrova@mail.example",
   "phone": "555 0177",
   "now": "Office coordinator at Harbor Dental",
   "applied": "2027-01-07T09:12:00",
   "from": "drive",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nI am free from March 1.\n\nThank you,\nElena Petrova\n\n## CV\n\nElena Petrova\nelena.petrova@mail.example, 555 0177\n\nOffice coordinator at Harbor Dental\n- Office coordinator at a dental practice since 2022\n- Billed patients and followed up on late payments\n- Weekdays suit me best\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "yes",
     "quote": "Office coordinator at a dental practice since 2022",
     "where": "cv"
    },
    "has-sent-invoices": {
     "mark": "yes",
     "quote": "Billed patients and followed up on late payments",
     "where": "cv"
    },
    "answers-phones-daily": {
     "mark": "unclear",
     "quote": null
    },
    "weekdays-8-to-5": {
     "mark": "yes",
     "quote": "Weekdays suit me best",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "no",
     "quote": "I am free from March 1",
     "where": "email"
    }
   },
   "cv": {
    "file": "example/elena-petrova.docx",
    "name": "Elena Petrova resume.docx",
    "kind": "docx",
    "links": [
     {
      "url": "https://example.com/elena-petrova",
      "label": "Work samples"
     }
    ]
   }
  },
  {
   "id": "diego-ramirez",
   "role": "office-manager",
   "name": "Diego Ramirez",
   "email": "diego.ramirez@mail.example",
   "phone": "555 0119",
   "now": "Counter assistant at Westside Tires",
   "applied": "2027-01-09T10:35:00",
   "from": "email",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nThank you,\nDiego Ramirez\n\n## CV\n\nDiego Ramirez\ndiego.ramirez@mail.example, 555 0119\n\nCounter assistant at Westside Tires\n- Helped in my uncle’s office for a few summers\n- Wrote up invoices and took cash and card\n- Took about 40 calls a day at a tire shop\n- Any weekday, 8 to 5\n- I can start right away\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "unclear",
     "quote": "Helped in my uncle’s office for a few summers",
     "where": "cv"
    },
    "has-sent-invoices": {
     "mark": "yes",
     "quote": "Wrote up invoices and took cash and card",
     "where": "cv"
    },
    "answers-phones-daily": {
     "mark": "yes",
     "quote": "Took about 40 calls a day at a tire shop",
     "where": "cv"
    },
    "weekdays-8-to-5": {
     "mark": "yes",
     "quote": "Any weekday, 8 to 5",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "yes",
     "quote": "I can start right away",
     "where": "cv"
    }
   },
   "cv": {
    "file": "example/diego-ramirez.pdf",
    "name": "Diego Ramirez resume.pdf",
    "kind": "pdf",
    "pages": 1
   }
  },
  {
   "id": "grace-liu",
   "role": "office-manager",
   "name": "Grace Liu",
   "email": "grace.liu@mail.example",
   "phone": "555 0163",
   "now": "Office manager at Kettle Creek Plumbing",
   "applied": "2027-01-10T12:20:00",
   "from": "email",
   "board": "Indeed",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nI am available from January 25.\n\nThank you,\nGrace Liu\n\n## CV\n\nGrace Liu\ngrace.liu@mail.example, 555 0163\n\nOffice manager at Kettle Creek Plumbing\n- Six years running the office of a plumbing firm\n- Weekly invoicing for 30 accounts\n- First voice our customers hear\n- I would need to finish at 3 on Fridays\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "yes",
     "quote": "Six years running the office of a plumbing firm",
     "where": "cv"
    },
    "has-sent-invoices": {
     "mark": "yes",
     "quote": "Weekly invoicing for 30 accounts",
     "where": "cv"
    },
    "answers-phones-daily": {
     "mark": "yes",
     "quote": "First voice our customers hear",
     "where": "cv"
    },
    "weekdays-8-to-5": {
     "mark": "unclear",
     "quote": "I would need to finish at 3 on Fridays",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "yes",
     "quote": "I am available from January 25",
     "where": "email"
    }
   },
   "cv": {
    "file": "example/grace-liu.pdf",
    "name": "Grace Liu resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/grace-liu",
      "label": "Work samples"
     }
    ]
   }
  },
  {
   "id": "owen-hart",
   "role": "office-manager",
   "name": "Owen Hart",
   "email": "owen.hart@mail.example",
   "phone": "555 0108",
   "now": "Service desk admin at Northline Motors",
   "applied": "2027-01-11T14:08:00",
   "from": "email",
   "board": "LinkedIn",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nThank you,\nOwen Hart\n\n## CV\n\nOwen Hart\nowen.hart@mail.example, 555 0108\n\nService desk admin at Northline Motors\n- Service desk admin at a car dealership since 2023\n- Booked 25 cars a day by phone\n- Monday to Friday is fine\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "yes",
     "quote": "Service desk admin at a car dealership since 2023",
     "where": "cv"
    },
    "has-sent-invoices": {
     "mark": "unclear",
     "quote": null
    },
    "answers-phones-daily": {
     "mark": "yes",
     "quote": "Booked 25 cars a day by phone",
     "where": "cv"
    },
    "weekdays-8-to-5": {
     "mark": "yes",
     "quote": "Monday to Friday is fine",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "unclear",
     "quote": null
    }
   },
   "cv": {
    "file": "example/owen-hart.pdf",
    "name": "Owen Hart resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/owen-hart",
      "label": "My references"
     }
    ]
   }
  },
  {
   "id": "hannah-schmidt",
   "role": "office-manager",
   "name": "Hannah Schmidt",
   "email": "hannah.schmidt@mail.example",
   "phone": "555 0184",
   "now": "Clinic receptionist and administrator",
   "applied": "2027-01-04T16:51:00",
   "from": "email",
   "board": "Indeed",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nI am free from January 20.\n\nThank you,\nHannah Schmidt\n\n## CV\n\nHannah Schmidt\nhannah.schmidt@mail.example, 555 0184\n\nClinic receptionist and administrator\n- Three years as a clinic receptionist\n- Familiar with billing\n- Two lines, all day\n- Weekdays only, please\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "yes",
     "quote": "Three years as a clinic receptionist",
     "where": "cv"
    },
    "has-sent-invoices": {
     "mark": "unclear",
     "quote": "Familiar with billing",
     "where": "cv"
    },
    "answers-phones-daily": {
     "mark": "yes",
     "quote": "Two lines, all day",
     "where": "cv"
    },
    "weekdays-8-to-5": {
     "mark": "yes",
     "quote": "Weekdays only, please",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "yes",
     "quote": "I am free from January 20",
     "where": "email"
    }
   },
   "choice": {
    "what": "interview",
    "by": "Dana",
    "on": "2027-01-05"
   },
   "interview": {
    "at": "2027-01-12T14:00",
    "mins": 45,
    "by": "Dana",
    "on": "2027-01-05",
    "added": "2027-01-05"
   },
   "mails": [
    {
     "id": "m1",
     "kind": "interview",
     "subject": "Interview for office manager",
     "body": "Hi Hannah,\n\nThank you for applying to be our office manager. I would like to meet you on Tuesday January 12 at 2:00 PM, at 1180 Shore Road, Lakeside. It takes about 45 minutes.\n\nIf that time does not suit you, reply and we will find another.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2027-01-05",
     "approved": "2027-01-05",
     "sent": "2027-01-05"
    }
   ],
   "cv": {
    "file": "example/hannah-schmidt.pdf",
    "name": "Hannah Schmidt resume.pdf",
    "kind": "pdf",
    "pages": 1
   }
  },
  {
   "id": "marcus-bell",
   "role": "office-manager",
   "name": "Marcus Bell",
   "email": "marcus.bell@mail.example",
   "phone": "555 0131",
   "now": "Office lead at Bell Ridge Roofing",
   "applied": "2027-01-02T19:26:00",
   "from": "email",
   "board": "Indeed",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nI can start on February 1.\n\nThank you,\nMarcus Bell\n\n## CV\n\nMarcus Bell\nmarcus.bell@mail.example, 555 0131\n\nOffice lead at Bell Ridge Roofing\n- Ran the office of a roofing company for four years\n- Invoices and card payments every Friday\n- I pick up before the second ring\n- 8 to 5 is what I work now\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "yes",
     "quote": "Ran the office of a roofing company for four years",
     "where": "cv"
    },
    "has-sent-invoices": {
     "mark": "yes",
     "quote": "Invoices and card payments every Friday",
     "where": "cv"
    },
    "answers-phones-daily": {
     "mark": "yes",
     "quote": "I pick up before the second ring",
     "where": "cv"
    },
    "weekdays-8-to-5": {
     "mark": "yes",
     "quote": "8 to 5 is what I work now",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "yes",
     "quote": "I can start on February 1",
     "where": "email"
    }
   },
   "choice": {
    "what": "interview",
    "by": "Dana",
    "on": "2027-01-03"
   },
   "interview": {
    "at": "2027-01-11T10:00",
    "mins": 45,
    "by": "Dana",
    "on": "2027-01-03",
    "added": "2027-01-03"
   },
   "mails": [
    {
     "id": "m1",
     "kind": "interview",
     "subject": "Interview for office manager",
     "body": "Hi Marcus,\n\nThank you for applying to be our office manager. I would like to meet you on Monday January 11 at 10:00 AM, at 1180 Shore Road, Lakeside. It takes about 45 minutes.\n\nIf that time does not suit you, reply and we will find another.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2027-01-03",
     "approved": "2027-01-03",
     "sent": "2027-01-03"
    }
   ],
   "met": "2027-01-11",
   "notes": {
    "two-years-of-office-work": {
     "said": "Ran the whole office alone when the owner was away",
     "by": "Dana",
     "on": "2027-01-11"
    },
    "has-sent-invoices": {
     "said": "Uses QuickBooks, sends invoices the same day",
     "by": "Dana",
     "on": "2027-01-11"
    },
    "can-start-by-february-1": {
     "said": "Gives two weeks’ notice, so February 1 works",
     "by": "Dana",
     "on": "2027-01-11"
    }
   },
   "cv": {
    "file": "example/marcus-bell.pdf",
    "name": "Marcus Bell resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/marcus-bell",
      "label": "My references"
     }
    ]
   }
  },
  {
   "id": "ruth-calloway",
   "role": "office-manager",
   "name": "Ruth Calloway",
   "email": "ruth.calloway@mail.example",
   "now": "Bookkeeper at Pine Street Books",
   "applied": "2027-01-05T20:14:00",
   "from": "email",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nThank you,\nRuth Calloway\n\n## CV\n\nRuth Calloway\nruth.calloway@mail.example\n\nBookkeeper at Pine Street Books\n- Kept the books for a shop since 2021\n- Send and chase invoices every week\n- Some phone work\n- I would prefer mornings\n- Free now\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "yes",
     "quote": "Kept the books for a shop since 2021",
     "where": "cv"
    },
    "has-sent-invoices": {
     "mark": "yes",
     "quote": "Send and chase invoices every week",
     "where": "cv"
    },
    "answers-phones-daily": {
     "mark": "unclear",
     "quote": "Some phone work",
     "where": "cv"
    },
    "weekdays-8-to-5": {
     "mark": "unclear",
     "quote": "I would prefer mornings",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "yes",
     "quote": "Free now",
     "where": "cv"
    }
   },
   "choice": {
    "what": "hold",
    "by": "Dana",
    "on": "2027-01-11",
    "until": "2027-01-26"
   },
   "mails": [
    {
     "id": "m1",
     "kind": "maybe",
     "subject": "Your application for office manager",
     "body": "Hi Ruth,\n\nThank you for applying to be our office manager. I am still meeting people for this job and will write to you with an answer by January 26.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2027-01-11"
    }
   ],
   "cv": {
    "file": "example/ruth-calloway.pdf",
    "name": "Ruth Calloway resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/ruth-calloway",
      "label": "Work samples"
     }
    ]
   }
  },
  {
   "id": "tom-okafor",
   "role": "office-manager",
   "name": "Tom Okafor",
   "email": "tom.okafor@mail.example",
   "now": "Warehouse picker at Dunmore Supply",
   "applied": "2027-01-08T07:42:00",
   "from": "email",
   "board": "Craigslist",
   "text": "## Email\n\nHello,\n\nI would like to apply for the office manager job. My resume is attached.\n\nThank you,\nTom Okafor\n\n## CV\n\nTom Okafor\ntom.okafor@mail.example\n\nWarehouse picker at Dunmore Supply\n- Any shift\n- Straight away\n",
   "checks": {
    "two-years-of-office-work": {
     "mark": "unclear",
     "quote": null
    },
    "has-sent-invoices": {
     "mark": "unclear",
     "quote": null
    },
    "answers-phones-daily": {
     "mark": "unclear",
     "quote": null
    },
    "weekdays-8-to-5": {
     "mark": "yes",
     "quote": "Any shift",
     "where": "cv"
    },
    "can-start-by-february-1": {
     "mark": "yes",
     "quote": "Straight away",
     "where": "cv"
    }
   },
   "choice": {
    "what": "no",
    "by": "Dana",
    "on": "2027-01-11",
    "must": "has-sent-invoices",
    "reason": "Has sent invoices"
   },
   "mails": [
    {
     "id": "m1",
     "kind": "no",
     "subject": "Your application for office manager",
     "body": "Hi Tom,\n\nThank you for applying to be our office manager. I will not be moving forward this time. The deciding point was “Has sent invoices”, and I could not see enough of that in your application.\n\nThank you for the time you put into it. I wish you well.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2027-01-11"
    }
   ],
   "cv": {
    "file": "example/tom-okafor.pdf",
    "name": "Tom Okafor resume.pdf",
    "kind": "pdf",
    "pages": 1
   }
  },
  {
   "id": "leo-santos",
   "role": "service-technician",
   "name": "Leo Santos",
   "email": "leo.santos@mail.example",
   "now": "Tire fitter, four years",
   "applied": "2027-01-10T09:12:00",
   "from": "email",
   "board": "Indeed",
   "text": "## Email\n\nHello,\n\nI would like to apply for the service technician job. My resume is attached.\n\nThank you,\nLeo Santos\n\n## CV\n\nLeo Santos\nleo.santos@mail.example\n\nTire fitter, four years\n- Four years as a tire fitter, some brake work\n- I have my own tool chest\n- I start at 6 now\n- Two weeks’ notice\n",
   "checks": {
    "two-years-on-brakes-and-suspension": {
     "mark": "unclear",
     "quote": "Four years as a tire fitter, some brake work",
     "where": "cv"
    },
    "holds-a-brake-certificate": {
     "mark": "unclear",
     "quote": null
    },
    "has-own-hand-tools": {
     "mark": "yes",
     "quote": "I have my own tool chest",
     "where": "cv"
    },
    "can-start-work-at-7": {
     "mark": "yes",
     "quote": "I start at 6 now",
     "where": "cv"
    },
    "can-start-by-february-15": {
     "mark": "yes",
     "quote": "Two weeks’ notice",
     "where": "cv"
    }
   },
   "cv": {
    "file": "example/leo-santos.pdf",
    "name": "Leo Santos resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/leo-santos",
      "label": "Work samples"
     }
    ]
   }
  },
  {
   "id": "amara-diallo",
   "role": "service-technician",
   "name": "Amara Diallo",
   "email": "amara.diallo@mail.example",
   "now": "Brake and suspension technician",
   "applied": "2027-01-05T10:35:00",
   "from": "email",
   "board": "Indeed",
   "text": "## Email\n\nHello,\n\nI would like to apply for the service technician job. My resume is attached.\n\nI am available February 8.\n\nThank you,\nAmara Diallo\n\n## CV\n\nAmara Diallo\namara.diallo@mail.example\n\nBrake and suspension technician\n- Five years on brakes and suspension\n- Brake certificate in progress\n- Full set of my own hand tools\n- Early starts are fine\n",
   "checks": {
    "two-years-on-brakes-and-suspension": {
     "mark": "yes",
     "quote": "Five years on brakes and suspension",
     "where": "cv"
    },
    "holds-a-brake-certificate": {
     "mark": "unclear",
     "quote": "Brake certificate in progress",
     "where": "cv"
    },
    "has-own-hand-tools": {
     "mark": "yes",
     "quote": "Full set of my own hand tools",
     "where": "cv"
    },
    "can-start-work-at-7": {
     "mark": "yes",
     "quote": "Early starts are fine",
     "where": "cv"
    },
    "can-start-by-february-15": {
     "mark": "yes",
     "quote": "I am available February 8",
     "where": "email"
    }
   },
   "choice": {
    "what": "interview",
    "by": "Dana",
    "on": "2027-01-06"
   },
   "interview": {
    "at": "2027-01-14T10:00",
    "mins": 45,
    "by": "Dana",
    "on": "2027-01-06",
    "added": "2027-01-06"
   },
   "mails": [
    {
     "id": "m1",
     "kind": "interview",
     "subject": "Interview for service technician",
     "body": "Hi Amara,\n\nThank you for applying to be our service technician. I would like to meet you on Thursday January 14 at 10:00 AM, at 1180 Shore Road, Lakeside. It takes about 45 minutes.\n\nIf that time does not suit you, reply and we will find another.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2027-01-06",
     "approved": "2027-01-06",
     "sent": "2027-01-06"
    }
   ],
   "cv": {
    "file": "example/amara-diallo.pdf",
    "name": "Amara Diallo resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/amara-diallo",
      "label": "My references"
     }
    ]
   }
  },
  {
   "id": "kurt-weiss",
   "role": "service-technician",
   "name": "Kurt Weiss",
   "email": "kurt.weiss@mail.example",
   "now": "Apprentice mechanic, third year",
   "applied": "2027-01-06T12:20:00",
   "from": "email",
   "board": "LinkedIn",
   "text": "## Email\n\nHello,\n\nI would like to apply for the service technician job. My resume is attached.\n\nI am free from February 1.\n\nThank you,\nKurt Weiss\n\n## CV\n\nKurt Weiss\nkurt.weiss@mail.example\n\nApprentice mechanic, third year\n- Third year apprentice, brakes daily\n- Brake certificate, June 2026\n- I am building up my tool kit\n- I open the shop at 7 now\n",
   "checks": {
    "two-years-on-brakes-and-suspension": {
     "mark": "yes",
     "quote": "Third year apprentice, brakes daily",
     "where": "cv"
    },
    "holds-a-brake-certificate": {
     "mark": "yes",
     "quote": "Brake certificate, June 2026",
     "where": "cv"
    },
    "has-own-hand-tools": {
     "mark": "unclear",
     "quote": "I am building up my tool kit",
     "where": "cv"
    },
    "can-start-work-at-7": {
     "mark": "yes",
     "quote": "I open the shop at 7 now",
     "where": "cv"
    },
    "can-start-by-february-15": {
     "mark": "yes",
     "quote": "I am free from February 1",
     "where": "email"
    }
   },
   "choice": {
    "what": "interview",
    "by": "Dana",
    "on": "2027-01-07"
   },
   "interview": {
    "at": "2027-01-15T09:00",
    "mins": 45,
    "by": "Dana",
    "on": "2027-01-07",
    "added": "2027-01-07"
   },
   "mails": [
    {
     "id": "m1",
     "kind": "interview",
     "subject": "Interview for service technician",
     "body": "Hi Kurt,\n\nThank you for applying to be our service technician. I would like to meet you on Friday January 15 at 9:00 AM, at 1180 Shore Road, Lakeside. It takes about 45 minutes.\n\nIf that time does not suit you, reply and we will find another.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2027-01-07",
     "approved": "2027-01-07",
     "sent": "2027-01-07"
    }
   ],
   "cv": {
    "file": "example/kurt-weiss.pdf",
    "name": "Kurt Weiss resume.pdf",
    "kind": "pdf",
    "pages": 1
   }
  },
  {
   "id": "nadia-rahal",
   "role": "service-technician",
   "name": "Nadia Rahal",
   "email": "nadia.rahal@mail.example",
   "now": "Technician at Hilltop Garage",
   "applied": "2026-12-20T14:08:00",
   "from": "email",
   "text": "## Email\n\nHello,\n\nI would like to apply for the service technician job. My resume is attached.\n\nI can start February 1.\n\nThank you,\nNadia Rahal\n\n## CV\n\nNadia Rahal\nnadia.rahal@mail.example\n\nTechnician at Hilltop Garage\n- Seven years, mostly brakes and steering\n- Brake and steering certificates\n- Own tools\n- 7 to 4 suits me\n",
   "checks": {
    "two-years-on-brakes-and-suspension": {
     "mark": "yes",
     "quote": "Seven years, mostly brakes and steering",
     "where": "cv"
    },
    "holds-a-brake-certificate": {
     "mark": "yes",
     "quote": "Brake and steering certificates",
     "where": "cv"
    },
    "has-own-hand-tools": {
     "mark": "yes",
     "quote": "Own tools",
     "where": "cv"
    },
    "can-start-work-at-7": {
     "mark": "yes",
     "quote": "7 to 4 suits me",
     "where": "cv"
    },
    "can-start-by-february-15": {
     "mark": "yes",
     "quote": "I can start February 1",
     "where": "email"
    }
   },
   "choice": {
    "what": "interview",
    "by": "Dana",
    "on": "2026-12-21"
   },
   "interview": {
    "at": "2027-01-07T11:00",
    "mins": 45,
    "by": "Dana",
    "on": "2026-12-21",
    "added": "2026-12-21"
   },
   "mails": [
    {
     "id": "m1",
     "kind": "interview",
     "subject": "Interview for service technician",
     "body": "Hi Nadia,\n\nThank you for applying to be our service technician. I would like to meet you on Thursday January 7 at 11:00 AM, at 1180 Shore Road, Lakeside. It takes about 45 minutes.\n\nIf that time does not suit you, reply and we will find another.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2026-12-21",
     "approved": "2026-12-21",
     "sent": "2026-12-21"
    },
    {
     "id": "m2",
     "kind": "offer",
     "subject": "Job offer: service technician",
     "body": "Hi Nadia,\n\nIt was good to meet you. I would like to offer you the job of service technician at Lakeside Auto Repair.\n\nPay: $32 an hour\nHours: Monday to Friday, 7 to 4\nPlace: 1180 Shore Road, Lakeside\nFirst day: Monday February 1\n\nPlease reply to say yes. If you have a question, reply to this email.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2027-01-09",
     "approved": "2027-01-09",
     "sent": "2027-01-09"
    }
   ],
   "met": "2027-01-07",
   "offer": {
    "pay": "$32 an hour",
    "start": "2027-02-01",
    "on": "2027-01-09",
    "by": "Dana"
   },
   "cv": {
    "file": "example/nadia-rahal.pdf",
    "name": "Nadia Rahal resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/nadia-rahal",
      "label": "My references"
     }
    ]
   }
  },
  {
   "id": "joel-berg",
   "role": "service-technician",
   "name": "Joel Berg",
   "email": "joel.berg@mail.example",
   "now": "Starts January 18",
   "applied": "2026-12-14T16:51:00",
   "from": "email",
   "board": "Indeed",
   "text": "## Email\n\nHello,\n\nI would like to apply for the service technician job. My resume is attached.\n\nI can start on January 18.\n\nThank you,\nJoel Berg\n\n## CV\n\nJoel Berg\njoel.berg@mail.example\n\nBrake technician\n- Four years at a brake centre\n- Certificate since 2023\n- Own tools\n- Mornings are best\n",
   "checks": {
    "two-years-on-brakes-and-suspension": {
     "mark": "yes",
     "quote": "Four years at a brake centre",
     "where": "cv"
    },
    "holds-a-brake-certificate": {
     "mark": "yes",
     "quote": "Certificate since 2023",
     "where": "cv"
    },
    "has-own-hand-tools": {
     "mark": "yes",
     "quote": "Own tools",
     "where": "cv"
    },
    "can-start-work-at-7": {
     "mark": "yes",
     "quote": "Mornings are best",
     "where": "cv"
    },
    "can-start-by-february-15": {
     "mark": "yes",
     "quote": "I can start on January 18",
     "where": "email"
    }
   },
   "choice": {
    "what": "interview",
    "by": "Dana",
    "on": "2026-12-15"
   },
   "interview": {
    "at": "2026-12-22T10:00",
    "mins": 45,
    "by": "Dana",
    "on": "2026-12-15",
    "added": "2026-12-15"
   },
   "mails": [
    {
     "id": "m1",
     "kind": "interview",
     "subject": "Interview for service technician",
     "body": "Hi Joel,\n\nThank you for applying to be our service technician. I would like to meet you on Tuesday December 22 at 10:00 AM, at 1180 Shore Road, Lakeside. It takes about 45 minutes.\n\nIf that time does not suit you, reply and we will find another.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2026-12-15",
     "approved": "2026-12-15",
     "sent": "2026-12-15"
    },
    {
     "id": "m2",
     "kind": "offer",
     "subject": "Job offer: service technician",
     "body": "Hi Joel,\n\nIt was good to meet you. I would like to offer you the job of service technician at Lakeside Auto Repair.\n\nPay: $30 an hour\nHours: Monday to Friday, 7 to 4\nPlace: 1180 Shore Road, Lakeside\nFirst day: Monday January 18\n\nPlease reply to say yes. If you have a question, reply to this email.\n\nBest,\nDana\nLakeside Auto Repair",
     "at": "2026-12-28",
     "approved": "2026-12-28",
     "sent": "2026-12-28"
    }
   ],
   "met": "2026-12-22",
   "offer": {
    "pay": "$30 an hour",
    "start": "2027-01-18",
    "on": "2026-12-28",
    "by": "Dana",
    "answer": "yes",
    "answered": "2026-12-30"
   },
   "tasks": {
    "0": "2027-01-05",
    "1": "2027-01-05"
   },
   "cv": {
    "file": "example/joel-berg.pdf",
    "name": "Joel Berg resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/joel-berg",
      "label": "Work samples"
     }
    ]
   }
  },
  {
   "id": "isla-reid",
   "role": "weekend-shop-assistant",
   "name": "Isla Reid",
   "email": "isla.reid@mail.example",
   "now": "Student, two years at a bakery counter",
   "applied": "2027-01-12T06:48:00",
   "from": "email",
   "board": "Indeed",
   "text": "## Email\n\nHello,\n\nI would like to apply for the weekend shop assistant job. My resume is attached.\n\nThank you,\nIsla Reid\n\n## CV\n\nIsla Reid\nisla.reid@mail.example\n\nStudent, two years at a bakery counter\n- Free every weekend\n- Two years at a bakery counter\n- Took cash and card all day\n- I can start this weekend\n",
   "checks": {
    "can-work-saturday-and-sunday": {
     "mark": "yes",
     "quote": "Free every weekend",
     "where": "cv"
    },
    "has-served-customers": {
     "mark": "yes",
     "quote": "Two years at a bakery counter",
     "where": "cv"
    },
    "has-taken-card-payments": {
     "mark": "yes",
     "quote": "Took cash and card all day",
     "where": "cv"
    },
    "can-start-by-january-30": {
     "mark": "yes",
     "quote": "I can start this weekend",
     "where": "cv"
    }
   },
   "cv": {
    "file": "example/isla-reid.pdf",
    "name": "Isla Reid resume.pdf",
    "kind": "pdf",
    "pages": 1
   }
  },
  {
   "id": "sam-pruitt",
   "role": "weekend-shop-assistant",
   "name": "Sam Pruitt",
   "email": "sam.pruitt@mail.example",
   "now": "Weekend cashier at Finch Books",
   "applied": "2027-01-12T07:31:00",
   "from": "email",
   "board": "Facebook",
   "text": "## Email\n\nHello,\n\nI would like to apply for the weekend shop assistant job. My resume is attached.\n\nI am free from January 23.\n\nThank you,\nSam Pruitt\n\n## CV\n\nSam Pruitt\nsam.pruitt@mail.example\n\nWeekend cashier at Finch Books\n- Every Saturday, most Sundays\n- Weekend cashier at a book shop\n- Ran the till on my own\n",
   "checks": {
    "can-work-saturday-and-sunday": {
     "mark": "unclear",
     "quote": "Every Saturday, most Sundays",
     "where": "cv"
    },
    "has-served-customers": {
     "mark": "yes",
     "quote": "Weekend cashier at a book shop",
     "where": "cv"
    },
    "has-taken-card-payments": {
     "mark": "yes",
     "quote": "Ran the till on my own",
     "where": "cv"
    },
    "can-start-by-january-30": {
     "mark": "yes",
     "quote": "I am free from January 23",
     "where": "email"
    }
   },
   "cv": {
    "file": "example/sam-pruitt.pdf",
    "name": "Sam Pruitt resume.pdf",
    "kind": "pdf",
    "pages": 1,
    "links": [
     {
      "url": "https://example.com/sam-pruitt",
      "label": "Work samples"
     }
    ]
   }
  }
 ]
};
