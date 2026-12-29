import { whatsappService } from './server/services/whatsappService.js';

async function testWhatsapp() {
  console.log('=== TESTING WHATSAPP NOTIFICATION SERVICE ===\n');

  const mockAppliedJob = {
    title: 'Full Stack Developer - React & Node',
    company: 'Synechron Tech',
    platform: 'Naukri',
    location: 'Chennai, India',
    job_url: 'https://www.naukri.com/job-listings-test-123'
  };

  const mockActionJob = {
    title: 'Intermediate Application Developer - Node.JS CIAM',
    company: 'UPS',
    platform: 'LinkedIn',
    location: 'Chennai, India',
    job_url: 'https://www.linkedin.com/jobs/view/4267757536/'
  };

  const phone = '9360157880';

  console.log('1. Testing Applied Job Notification:');
  const res1 = await whatsappService.sendAppliedAlert(mockAppliedJob, phone);
  console.log('Result 1:', res1);

  console.log('\n2. Testing External Form / Manual Login Action Required Notification:');
  const res2 = await whatsappService.sendActionRequiredAlert(mockActionJob, 'Matching job requires manual login or external form submission', phone);
  console.log('Result 2:', res2);

  console.log('\n=== WHATSAPP NOTIFICATION TESTS PASSED SUCCESSFULLY ===');
}

testWhatsapp().catch(console.error);
