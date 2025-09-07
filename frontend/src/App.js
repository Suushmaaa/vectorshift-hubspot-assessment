// frontend/src/App.js
import React from 'react';


// Import integration functions
import { connectAirtable, getAirtableCredentials, fetchAirtableItems } from './integrations/airtable';
import { connectNotion, getNotionCredentials, fetchNotionItems } from './integrations/notion';
import { connectHubSpot, getHubSpotCredentials, fetchHubSpotItems } from './integrations/hubspot';
import { connectSlack, getSlackCredentials, fetchSlackItems } from './integrations/slack';

function App() {
  const userId = "test_user";
  const orgId = "test_org";

  const handleAirtableConnect = async () => {
    console.log("Connecting to Airtable...");
    await connectAirtable(userId, orgId);
  };

  const handleNotionConnect = async () => {
    console.log("Connecting to Notion...");
    await connectNotion(userId, orgId);
  };

  const handleHubSpotConnect = async () => {
    console.log("Connecting to HubSpot...");
    const result = await connectHubSpot(userId, orgId);
    if (result.success) {
      console.log("HubSpot OAuth popup opened");
      
      // Wait for OAuth completion then fetch items
      setTimeout(async () => {
        try {
          const credResult = await getHubSpotCredentials(userId, orgId);
          if (credResult.success) {
            const itemsResult = await fetchHubSpotItems(credResult.credentials);
            if (itemsResult.success) {
              console.log(`HubSpot Integration Success! Retrieved ${itemsResult.items.length} items`);
              console.table(itemsResult.items.slice(0, 10)); // Show first 10 items
            }
          }
        } catch (error) {
          console.error("HubSpot integration error:", error);
        }
      }, 8000);
    }
  };

  const handleSlackConnect = async () => {
    console.log("Connecting to Slack...");
    await connectSlack(userId, orgId);
  };

  return (
    <div className="App">
      <header className="App-header">
        <h1>VectorShift Integrations</h1>
        <div className="integrations-grid">
          
          <div className="integration-card">
            <h3>Airtable</h3>
            <button onClick={handleAirtableConnect} className="connect-button">
              Connect Airtable
            </button>
          </div>

          <div className="integration-card">
            <h3>Notion</h3>
            <button onClick={handleNotionConnect} className="connect-button">
              Connect Notion
            </button>
          </div>

          <div className="integration-card">
            <h3>HubSpot</h3>
            <button onClick={handleHubSpotConnect} className="connect-button">
              Connect HubSpot
            </button>
            <p className="integration-description">
              Import contacts, companies, and deals
            </p>
          </div>

          <div className="integration-card">
            <h3>Slack</h3>
            <button onClick={handleSlackConnect} className="connect-button">
              Connect Slack
            </button>
          </div>

        </div>
        
        <div className="instructions">
          <h3>Instructions:</h3>
          <ol>
            <li>Click "Connect HubSpot" to start OAuth flow</li>
            <li>Complete authorization in popup window</li>
            <li>Check browser console for results</li>
            <li>Items will be logged to console table</li>
          </ol>
        </div>
      </header>
    </div>
  );
}

export default App;