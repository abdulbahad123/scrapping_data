import { GoogleGenerativeAI } from '@google/generative-ai';

export class AIService {
  constructor(apiKey = process.env.GEMINI_API_KEY) {
    this.apiKey = apiKey;
    this.genAI = apiKey ? new GoogleGenerativeAI(apiKey) : null;
  }

  /**
   * Generates a tailored response for job application form questions and chatbots.
   */
  async answerQuestion(questionText, jobContext = {}, userProfile = {}) {
    const portfolioUrl = userProfile.portfolioUrl || 'https://abdulbahaddev.vercel.app/';
    const totalExp = userProfile.totalExperience || '2';

    const formatYears = (val) => {
      if (!val) return '2 Years';
      const strVal = String(val).trim();
      const num = parseInt(strVal, 10);
      if (isNaN(num)) return strVal;
      return num === 1 ? `${num} Year` : `${num} Years`;
    };

    if (!questionText || typeof questionText !== 'string') return formatYears(totalExp);
    const questionLower = questionText.toLowerCase().trim();

    // 1. Specific Tech Stack Skill Experience dynamic matching
    const knownSkills = [
      { names: ['react', 'reactjs', 'react.js'], exp: totalExp },
      { names: ['node', 'nodejs', 'node.js'], exp: totalExp },
      { names: ['next', 'nextjs', 'next.js'], exp: totalExp },
      { names: ['express', 'expressjs'], exp: totalExp },
      { names: ['mongo', 'mongodb'], exp: totalExp },
      { names: ['js', 'javascript'], exp: totalExp },
      { names: ['ts', 'typescript'], exp: totalExp },
      { names: ['full stack', 'fullstack', 'web development'], exp: totalExp },
      { names: ['html', 'css', 'tailwind'], exp: totalExp },
      { names: ['python', 'django', 'fastapi'], exp: '1' },
      { names: ['golang', 'go'], exp: '1' },
      { names: ['sql', 'sqlite', 'postgres'], exp: totalExp }
    ];

    if (questionLower.includes('experience') || questionLower.includes('years') || questionLower.includes('how many')) {
      for (const skill of knownSkills) {
        if (skill.names.some(n => questionLower.includes(n))) {
          return formatYears(skill.exp);
        }
      }
      return formatYears(totalExp);
    }

    if (questionLower.includes('ctc') || questionLower.includes('salary') || questionLower.includes('package') || questionLower.includes('compensation')) {
      if (questionLower.includes('current') || questionLower.includes('present') || questionLower.includes('drawn')) {
        return userProfile.currentCtc || '600000';
      }
      return userProfile.expectedCtc || '1000000';
    }

    if (questionLower.includes('notice period') || questionLower.includes('notice') || questionLower.includes('how soon') || questionLower.includes('joining') || questionLower.includes('join')) {
      return userProfile.noticePeriod || 'Immediate / 15 Days';
    }

    if (questionLower.includes('location') || questionLower.includes('city') || questionLower.includes('relocate') || questionLower.includes('willing') || questionLower.includes('onsite')) {
      return 'Yes';
    }

    if (questionLower.includes('degree') || questionLower.includes('qualification') || questionLower.includes('education') || questionLower.includes('graduat')) {
      return "Bachelor's Degree";
    }

    if (questionLower.includes('employed') || questionLower.includes('working') || questionLower.includes('currently')) {
      return 'Yes';
    }

    if (questionLower.includes('portfolio') || questionLower.includes('website') || questionLower.includes('link') || questionLower.includes('url')) {
      return portfolioUrl;
    }

    if (questionLower.includes('github')) {
      return userProfile.githubUrl || 'https://github.com';
    }

    if (questionLower.includes('linkedin')) {
      return userProfile.linkedinUrl || 'https://www.linkedin.com/in/abdulbahad';
    }

    if (questionLower.includes('phone') || questionLower.includes('mobile') || questionLower.includes('contact')) {
      return userProfile.phone || '+91 9876543210';
    }

    // Use Gemini AI if API Key is available
    if (this.genAI && this.apiKey) {
      try {
        const model = this.genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
        const prompt = `
You are an expert candidate named Abdul Bahad answering a job recruiter chatbot question for a ${jobContext.title || 'Full Stack Developer'} role.

Candidate Profile:
- Name: Abdul Bahad
- Skills: ${userProfile.skills || 'React.js, Node.js, Express.js, MongoDB, Next.js, JavaScript, TypeScript'}
- Total Experience: ${totalExp} years
- Portfolio: ${portfolioUrl}
- Location: ${userProfile.location || 'Chennai, India'}

Question Asked by Recruiter: "${questionText}"

Instructions:
1. Give a direct, precise, single answer suitable for typing into a chat box.
2. If asking for years of experience, return formatted experience with "Year" or "Years" (e.g. "1 Year" for 1, or "2 Years" for 2). Never return just a plain number like "1" or "2".
3. If asking for a short explanation, return a single clear sentence. Do not include introductory text like "Sure" or "Here is the answer".
`;
        const result = await model.generateContent(prompt);
        let responseText = result.response?.text()?.trim();
        if (responseText) {
          if (questionLower.includes('experience') || questionLower.includes('years') || questionLower.includes('how many')) {
            responseText = formatYears(responseText);
          }
          return responseText;
        }
      } catch (err) {
        console.warn('Gemini AI call failed, falling back to dynamic smart defaults:', err.message);
      }
    }

    if (questionLower.includes('why') && (questionLower.includes('hire') || questionLower.includes('suitable') || questionLower.includes('apply'))) {
      return `I bring ${formatYears(totalExp)} of hands-on experience in React.js, Node.js, and Full Stack Development. Portfolio: ${portfolioUrl}`;
    }

    return formatYears(totalExp);
  }

  /**
   * Generates a custom cover note for startup / Wellfound applications
   */
  async generateCoverNote(jobTitle, companyName, userProfile = {}) {
    const portfolioUrl = userProfile.portfolioUrl || 'https://abdulbahaddev.vercel.app/';

    if (this.genAI && this.apiKey) {
      try {
        const model = this.genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
        const prompt = `
Write a short, engaging 3-sentence application note to the founder/recruiter at ${companyName} for the ${jobTitle} position from Abdul Bahad.
Skills: ${userProfile.skills || 'React.js, Node.js, Express.js, MongoDB, Next.js'}.
Portfolio: ${portfolioUrl}.
Be enthusiastic, concise, and professional.
`;
        const result = await model.generateContent(prompt);
        return result.response.text().trim();
      } catch (err) {
        console.warn('Gemini note generation failed:', err.message);
      }
    }

    return `Hi team at ${companyName}, I'm Abdul Bahad, a Full Stack Developer experienced in React.js, Node.js, MongoDB, and Next.js. Check out my live projects on my portfolio: ${portfolioUrl}. I'm excited about the ${jobTitle} role!`;
  }
}

export const aiService = new AIService();
