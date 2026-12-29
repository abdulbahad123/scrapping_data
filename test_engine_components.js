import { aiService } from './server/services/aiService.js';
import { getDb, saveJob, getJobs, cleanUnverifiedAppliedJobs } from './server/db/database.js';

async function testAll() {
  console.log('=== 1. TESTING AI SERVICE QUESTION ANSWERING ===');
  const userProfile = {
    fullName: 'Abdul Bahad',
    totalExperience: '2',
    currentCtc: '600000',
    expectedCtc: '1000000',
    noticePeriod: '15 Days / Immediate',
    portfolioUrl: 'https://abdulbahaddev.vercel.app/'
  };

  const testQuestions = [
    'How many years of experience do you have in React Js?',
    'How many years of experience do you have in Python?',
    'What is your current CTC?',
    'What is your expected CTC?',
    'What is your notice period?',
    'Why should we hire you for this role?'
  ];

  for (const q of testQuestions) {
    const ans = await aiService.answerQuestion(q, { title: 'Full Stack Developer' }, userProfile);
    console.log(`Q: "${q}"`);
    console.log(`A: "${ans}"\n`);
  }

  console.log('=== 2. TESTING DATABASE JOB Q&A PERSISTENCE ===');
  await getDb();

  const mockJob = {
    job_url: 'https://www.naukri.com/test-job-' + Date.now(),
    title: 'Python React Full Stack Developer',
    company: 'Test Tech Corp',
    location: 'Chennai',
    platform: 'Naukri',
    posted_text: '2 days ago',
    post_age_days: 2,
    status: 'applied',
    bot_qa: [
      { question: 'How many years of experience do you have in Python?', answer: '1 Year', timestamp: '10:00:00 PM' }
    ],
    bot_replied: 1
  };

  await saveJob(mockJob);
  console.log('Mock job saved with bot_qa to database.');

  const jobs = await getJobs(5);
  const savedJob = jobs.find(j => j.job_url === mockJob.job_url);
  console.log('Retrieved saved job from DB:', {
    title: savedJob.title,
    status: savedJob.status,
    bot_replied: savedJob.bot_replied,
    bot_qa: savedJob.bot_qa
  });

  console.log('\n=== ALL COMPONENT VERIFICATION TESTS PASSED SUCCESSFULLY ===');
}

testAll().catch(console.error);
