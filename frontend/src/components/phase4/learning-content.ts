/**
 * Phase 4A · Communication Excellence: learning guidance shown around the existing modules.
 *
 * Wording to be reviewed by Technetics (decision review §0.7, dependency 8), like the server's
 * content catalogue (backend/app/services/phase4_content.py). This file only adds guidance and
 * "say it aloud" practice: it creates no new requirement and saves nothing. Everything a student
 * saves still goes through the existing Phase 4 API (introductions, project stories, practice
 * log, rewrites, showcase notes, self-assessments). Examples are labelled "Example only" and are
 * hypothetical; nothing here asks a student to invent experience, results or impact.
 */

import type { CommunicationStep } from "./shared";

export type StepKey = CommunicationStep["key"];

export interface GuideExample {
  tone: "good" | "avoid";
  text: string;
}

export interface Guide {
  key: string;
  title: string;
  points: string[];
  examples?: GuideExample[];
}

export interface Exercise {
  key: string;
  title: string;
  minutes: number;
  steps: string[];
}

export interface StepLearning {
  /** One line: the skill this step builds. */
  tagline: string;
  learn: string[];
  why: string;
  /** Plain-language summary of what the server requires for this step (rules unchanged). */
  complete: string[];
  guides: Guide[];
  exercises: Exercise[];
}

export const SECTION_INTRO = {
  title: "Communication Excellence",
  why:
    "Employers hire people who can explain their work clearly. Good communication turns the projects you built in " +
    "Phases 2 and 3 into something an interviewer, a manager or a teammate can quickly understand and trust.",
  outcomes: [
    "Introduce yourself professionally in 30 seconds, 60 seconds and 2 minutes.",
    "Explain each of your projects: the problem, your approach, the tools and the actual outcome.",
    "Speak clearly and calmly, at a steady pace, with useful pauses.",
    "Communicate professionally with colleagues, and disagree respectfully.",
    "Plan and deliver a 5 to 7 minute presentation of your work.",
  ],
};

export const LEARNING: Record<StepKey, StepLearning> = {
  introduction: {
    tagline: "A clear, honest professional introduction",
    learn: [
      "A simple structure for “Tell me about yourself”.",
      "How to present your background, education and skills.",
      "How to describe strengths with evidence, not adjectives.",
      "How to state your career interests and goal clearly.",
    ],
    why:
      "“Tell me about yourself” is usually the first question in an interview. A calm, well-structured answer sets the " +
      "tone for the rest of the conversation.",
    complete: [
      "Write all three introductions (30 seconds, 60 seconds and 2 minutes).",
      "Each one must be within its word range. The word counter shows when it is.",
    ],
    guides: [
      {
        key: "structure",
        title: "Structure: present, past, future",
        points: [
          "Present: who you are now and the role you are preparing for.",
          "Past: your education and how you built your skills, including your Technetics projects.",
          "Future: what you want to do next and why this kind of role interests you.",
          "Keep the order the same in all three versions; only the amount of detail changes.",
        ],
        examples: [
          {
            tone: "good",
            text:
              "Example only: “I’m Rahul, a commerce graduate preparing for a data analyst role. Over the last six months I " +
              "learned SQL, Python and Power BI and built three practice projects. I’d like to start in a team where I can " +
              "turn business questions into clear reports.”",
          },
        ],
      },
      {
        key: "background",
        title: "Personal and academic background",
        points: [
          "Mention your degree, college and year in one sentence; you do not need marks unless asked.",
          "If you are changing direction (for example from mechanical engineering to data), say what made you change. It shows motivation.",
          "Keep personal details professional: where you are based and your availability are enough.",
        ],
        examples: [
          { tone: "good", text: "Example only: “I studied B.Sc. Statistics at a college in Pune, which is where I first enjoyed working with data.”" },
          { tone: "avoid", text: "Example only: listing every subject, school and family detail before reaching your skills." },
        ],
      },
      {
        key: "strengths",
        title: "Skills and strengths, with evidence",
        points: [
          "Name two or three skills and attach a real example to each: “SQL — I wrote the queries for my retail sales project.”",
          "A strength is believable when you show it, for example “I check my totals against the source data before I share a report.”",
          "Say what you are still learning. It sounds honest and confident, not weak.",
        ],
        examples: [
          { tone: "good", text: "Example only: “I’m careful with data quality: in my Python project I found and fixed duplicate rows before the analysis.”" },
          { tone: "avoid", text: "Example only: “I am hardworking, dedicated, a quick learner and a team player.” (adjectives without evidence)" },
        ],
      },
      {
        key: "goals",
        title: "Career interests and goals",
        points: [
          "State one clear goal: the role, the kind of work, and what you want to learn there.",
          "Link the goal to your projects so it sounds planned, not generic.",
          "Avoid goals that sound like you will leave soon, such as “I want to do an MBA next year.”",
        ],
        examples: [
          { tone: "good", text: "Example only: “In the next two years I want to grow as a data analyst, especially in dashboard design and SQL performance.”" },
        ],
      },
    ],
    exercises: [
      {
        key: "evidence",
        title: "Strength + evidence",
        minutes: 5,
        steps: [
          "Pick your two strongest skills.",
          "For each, finish the sentence aloud: “For example, in my … project I …”.",
          "Use the best sentence in your 60-second introduction.",
        ],
      },
      {
        key: "three-lengths",
        title: "Say it at three lengths",
        minutes: 10,
        steps: [
          "Read your 30-second version aloud with the timer below.",
          "Then the 60-second and 2-minute versions. Notice which parts you add each time.",
          "If one runs long, cut a detail, not the structure.",
        ],
      },
    ],
  },

  project_stories: {
    tagline: "Explain your projects in a structured, understandable way",
    learn: [
      "A clear story: problem, approach, technology, implementation and outcome.",
      "How to explain technical ideas in simple language.",
      "How to describe your own contribution accurately.",
      "How to talk about results and limitations honestly.",
    ],
    why:
      "Interviewers usually ask you to walk them through a project. A structured story shows that you understand what you " +
      "built and why, and that you can explain it to people who are not technical.",
    complete: [
      "Write one project story each for SQL, Python and Power BI, using repositories from your Phase 3 portfolio.",
      "Complete every field and confirm that the results are your own.",
    ],
    guides: [
      {
        key: "shape",
        title: "The story shape",
        points: [
          "Problem: the question the project answers, in one or two sentences.",
          "Approach: how you decided to tackle it, and why.",
          "Technology: the tools, languages and libraries you used, and what each one did.",
          "Implementation: the main steps, including what did not work at first.",
          "Outcome: what you actually found or built, its limitations and what you would improve.",
          "The form below asks for the same parts in more detail (What, Why, Who, When, Where, How, then the specifics).",
        ],
      },
      {
        key: "simple",
        title: "Explaining technical concepts simply",
        points: [
          "Answer first, in one plain sentence. Then give an everyday comparison. Then the technical detail.",
          "Define each technical term the first time you use it.",
          "Check understanding: “Does that make sense, or shall I show an example?”",
        ],
        examples: [
          {
            tone: "good",
            text:
              "Example only: “A LEFT JOIN keeps every customer, even those with no orders, like a class register that lists " +
              "every student whether or not they submitted homework.”",
          },
          { tone: "avoid", text: "Example only: starting with syntax and jargon before saying what the query answers." },
        ],
      },
      {
        key: "contribution",
        title: "Your contribution, accurately",
        points: [
          "Use “I” for what you did and “we” for team work. Say who did what.",
          "Credit tutorials, templates and datasets you used.",
          "Quote only numbers you can explain. If the data was public or sample data, say so.",
        ],
        examples: [
          { tone: "good", text: "Example only: “I cleaned the data and wrote all the SQL. The dashboard layout followed a template from a course.”" },
          { tone: "avoid", text: "Example only: “My analysis increased the company’s revenue by 30%.” (for a practice project)" },
        ],
      },
    ],
    exercises: [
      {
        key: "one-minute",
        title: "The one-minute project",
        minutes: 5,
        steps: [
          "Explain one project aloud in about one minute: problem, approach, outcome.",
          "Then answer, aloud, “What would you do differently?”",
          "Log it in Foundations › Speaking Practice as “A project story” if you want it to count as a practice session.",
        ],
      },
      {
        key: "grandparent",
        title: "Explain it to someone non-technical",
        minutes: 5,
        steps: [
          "Pick one technical step from a project, for example removing duplicates or building a measure.",
          "Explain it as if to a relative with no technical background, using an everyday comparison.",
          "Write the best comparison into the “How” or “Methodology” field.",
        ],
      },
    ],
  },

  foundations: {
    tagline: "Clear, calm and professional spoken communication",
    learn: [
      "English fluency habits and clear pronunciation.",
      "Controlling speed, tone, volume and pauses.",
      "Speaking calmly and confidently.",
      "Explaining complex ideas simply.",
      "Professional conversations and workplace communication.",
    ],
    why:
      "How you say something affects how well it is understood. Clear, steady speech and professional manners make " +
      "colleagues and interviewers trust what you say.",
    complete: [
      "Log at least three speaking practice sessions (Speaking Practice).",
      "Rewrite all four messages so they are professional (Professional Communication). The lessons and “I have read” ticks are optional.",
    ],
    guides: [
      {
        key: "fluency",
        title: "English fluency",
        points: [
          "Use short sentences. One idea per sentence is easier to say and to follow.",
          "Linking words make speech flow: first, then, because, so, however, for example, finally.",
          "Practise a little every day: ten minutes of speaking aloud does more than one long session a week.",
          "If you make a mistake, correct it calmly and continue: “Sorry, I mean the second quarter.”",
        ],
      },
      {
        key: "pronunciation",
        title: "Clear pronunciation and articulation",
        points: [
          "Open your mouth slightly more than usual and finish the ends of words (“reports”, not “repor”).",
          "Slow down on names, numbers and technical terms; these are the words listeners most often miss.",
          "Stress the important word in a sentence: in “The NORTH region had the highest margin”, the stress on “north” tells the listener what matters.",
          "Clear does not mean a particular accent. Your own accent is fine when your words are clear.",
        ],
      },
      {
        key: "voice",
        title: "Speed, tone and volume",
        points: [
          "Speed: aim for about 120 to 140 words per minute, slower than normal conversation.",
          "Tone: sound interested; let your voice settle at the end of a statement.",
          "Volume: speak so the person furthest from you, or the microphone on a call, hears you without effort. Do not drop your voice at the end of sentences.",
        ],
      },
      {
        key: "calm",
        title: "Calm, confident delivery",
        points: [
          "Before you start, breathe in slowly for four counts and out for four.",
          "Confidence comes from preparation: know your first two sentences by heart.",
          "Look at the listener (or the camera) at the end of each key point.",
        ],
      },
      {
        key: "explain",
        title: "Explaining complex concepts simply",
        points: [
          "Start with why it matters to the listener, then what it is, then how it works.",
          "Use one example or comparison, not several.",
          "Stop and check: “Shall I go into more detail?”",
        ],
        examples: [
          {
            tone: "good",
            text:
              "Example only: “A dashboard filter is like choosing one shelf in a library: the whole library is still there, " +
              "but you only see the books on that shelf.”",
          },
        ],
      },
      {
        key: "conversations",
        title: "Professional conversations",
        points: [
          "Meetings: arrive prepared, keep updates short (done, next, blocked), and note actions.",
          "Calls: introduce yourself, state the purpose in the first sentence, and summarise what was agreed at the end.",
          "Messages: greeting, clear request with a deadline, polite close. The lessons below go deeper.",
        ],
        examples: [
          {
            tone: "good",
            text: "Example only: “Hello Meera, this is Arjun from the reporting team. I’m calling about the March sales file. Do you have two minutes?”",
          },
        ],
      },
    ],
    exercises: [
      {
        key: "pause-marking",
        title: "Mark your pauses",
        minutes: 5,
        steps: [
          "Copy your 60-second introduction and put a “/” where a short pause helps.",
          "Read it aloud with the timer below, pausing at every “/”.",
          "Compare the time with your first reading; a little slower is usually better.",
        ],
      },
      {
        key: "articulation",
        title: "Clear endings drill",
        minutes: 3,
        steps: [
          "Say slowly, then at normal speed: “reports, results, datasets, insights, requirements”.",
          "Then: “The analysis tested sixty-six samples across six districts.”",
          "Keep every final sound clear, even at normal speed.",
        ],
      },
      {
        key: "explain-60",
        title: "Explain a concept in 60 seconds",
        minutes: 5,
        steps: [
          "Choose one concept you used, such as a JOIN, a measure or data cleaning.",
          "Explain it aloud in 60 seconds: why it matters, what it is, one comparison.",
          "Log the session below as “Free topic” and rate yourself honestly.",
        ],
      },
    ],
  },

  showcase: {
    tagline: "Present your work with structure, honesty and confidence",
    learn: [
      "How to structure a 5 to 7 minute presentation.",
      "Delivery: opening, transitions, timing and closing.",
      "How to communicate outcomes and limitations honestly.",
      "How to handle questions calmly.",
      "How to measure your progress with the final self-assessment.",
    ],
    why:
      "The showcase brings everything together: your introduction, your project stories and your speaking skills. It is " +
      "the closest practice to a real interview presentation.",
    complete: [
      "Write speaker notes for all six parts of the outline.",
      "Prepare three likely questions with honest answers.",
      "Complete the final self-assessment (your starting point must also be saved; see the Phase 4 overview).",
      "Then submit Phase 4. The checklist is optional.",
    ],
    guides: [
      {
        key: "structure",
        title: "Presentation structure",
        points: [
          "Opening: greet, introduce yourself in one or two sentences, and say what you will show.",
          "Body: one project at a time, each with the question, the data, your approach and the result.",
          "Learning: honest limitations and what you would improve.",
          "Close: a one-sentence summary, thanks, and an invitation to ask questions.",
        ],
      },
      {
        key: "delivery",
        title: "Delivery",
        points: [
          "Use transitions so the audience knows where you are: “That was the SQL project. Next, Python.”",
          "Show one screen at a time and point to the one number or chart that matters.",
          "Rehearse with the 7-minute timer at least twice, out loud and standing up if you can.",
        ],
      },
      {
        key: "outcomes",
        title: "Communicating outcomes",
        points: [
          "Say the result, then what it means: “Discounts above 20% were linked to losses, so the business could review its discount policy.”",
          "Be clear about what the result cannot show, for example because the data was a public sample.",
          "If someone challenges a result, thank them, explain how you checked it, and say what you would check next.",
        ],
      },
    ],
    exercises: [
      {
        key: "dry-run",
        title: "Full dry run",
        minutes: 10,
        steps: [
          "Open your GitHub projects in separate tabs, in the order of your outline.",
          "Present the whole outline aloud with the 7-minute timer below.",
          "Note where you ran long or lost your place, and adjust your speaker notes.",
        ],
      },
    ],
  },
};

/** Shown in Showcase only. Recording is a later stage (Phase 4C, gate G6) and is not active now. */
export const RECORDING_PLACEHOLDER = {
  title: "Voice recording: coming in a later stage",
  body:
    "A later update may let you record a rehearsal on your own device and play it back. It is not available yet: this " +
    "page does not use your microphone, and no audio is captured or stored. For now, rehearse aloud with the timer, or " +
    "ask a friend or mentor to listen and give feedback.",
};
