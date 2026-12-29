import { NaukriEngine } from './server/engines/naukriEngine.js';
import { LinkedInEngine } from './server/engines/linkedinEngine.js';
import { IndeedEngine } from './server/engines/indeedEngine.js';
import { getDb } from './server/db/database.js';

async function testDynamicApplication() {
  console.log('====================================================');
  console.log('🧪 DYNAMIC LIVE JOB APPLICATION TEST SUITE');
  console.log('====================================================\n');

  await getDb();

  const userProfile = {
    fullName: 'Abdul Bahad',
    email: 'abdulbahad@nooryak.com',
    phone: '+91 9876543210',
    portfolioUrl: 'https://abdulbahaddev.vercel.app/',
    resumePath: 'D:\\jobautomatic\\Abdulbahad_resume.pdf',
    totalExperience: '2',
    currentCtc: '600000',
    expectedCtc: '1000000',
    noticePeriod: '15 Days / Immediate'
  };

  const options = {
    freshnessDays: 7,
    dryRun: false, // LIVE RUN TO TEST ACTUAL APPLY / VERIFICATION
    applySpeed: 'fast',
    techStackKeywords: 'React, Node, Next, Express, MongoDB, JavaScript, TypeScript',
    userProfile,
    onLog: (msg, level = 'info') => console.log(`[${level.toUpperCase()}] ${msg}`),
    onJobFound: (job) => {}
  };

  const resultsSummary = [];

  // 1. TEST LINKEDIN ENGINE DYNAMICALLY
  console.log('\n----------------------------------------------------');
  console.log('🔹 1. TESTING LINKEDIN ENGINE DYNAMICALLY');
  console.log('----------------------------------------------------');
  try {
    const linkedin = new LinkedInEngine(options);
    const linkedinJobs = await linkedin.run('Full Stack Developer', 'Chennai, India');

    for (const j of linkedinJobs) {
      const isApplied = j.status === 'applied';
      resultsSummary.push({
        title: j.title,
        company: j.company,
        platform: 'LinkedIn',
        applied: isApplied,
        status: j.status,
        reason: j.failure_reason || (isApplied ? 'Application Submitted & Verified' : 'Application Unsubmitted / Verification Failed')
      });
    }
  } catch (err) {
    console.error('LinkedIn Dynamic Test Error:', err.message);
  }

  // 2. TEST NAUKRI ENGINE DYNAMICALLY
  console.log('\n----------------------------------------------------');
  console.log('🔹 2. TESTING NAUKRI ENGINE DYNAMICALLY');
  console.log('----------------------------------------------------');
  try {
    const naukri = new NaukriEngine(options);
    const naukriJobs = await naukri.run('Full Stack Developer', 'Chennai, India', '0-2 Yrs');

    for (const j of naukriJobs) {
      const isApplied = j.status === 'applied';
      resultsSummary.push({
        title: j.title,
        company: j.company,
        platform: 'Naukri',
        applied: isApplied,
        status: j.status,
        reason: j.failure_reason || (isApplied ? 'Application Submitted & Verified' : 'Application Unsubmitted / Verification Failed')
      });
    }
  } catch (err) {
    console.error('Naukri Dynamic Test Error:', err.message);
  }

  // 3. PRINT DETAILED TRUE/FALSE DYNAMIC REPORT
  console.log('\n====================================================');
  console.log('📊 DYNAMIC APPLICATION VERIFICATION REPORT');
  console.log('====================================================');
  
  if (resultsSummary.length === 0) {
    console.log('No matching tech stack jobs were discovered in search.');
  } else {
    resultsSummary.forEach((item, index) => {
      const icon = item.applied ? '✅ TRUE' : '❌ FALSE';
      console.log(`\nJob #${index + 1}: "${item.title}"`);
      console.log(`Company : ${item.company}`);
      console.log(`Platform: ${item.platform}`);
      console.log(`Result  : applied = ${item.applied ? 'TRUE' : 'FALSE'} (${icon})`);
      console.log(`Reason  : ${item.reason}`);
    });
  }

  console.log('\n====================================================');
  console.log('✨ DYNAMIC TEST SUITE COMPLETED SUCCESSFULLY');
  console.log('====================================================');
}

testDynamicApplication().catch(console.error);
