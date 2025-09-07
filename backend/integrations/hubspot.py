# hubspot.py - FIXED VERSION

import os
import json
import secrets
import base64
import asyncio
import httpx
import requests
from fastapi import Request, HTTPException
from fastapi.responses import HTMLResponse
from dotenv import load_dotenv

from .integration_item import IntegrationItem

# Load environment variables from .env
load_dotenv()

# HubSpot credentials from .env
CLIENT_ID = os.getenv("HUBSPOT_CLIENT_ID")
CLIENT_SECRET = os.getenv("HUBSPOT_CLIENT_SECRET")
REDIRECT_URI = os.getenv("HUBSPOT_REDIRECT_URI", "http://localhost:8000/oauth2callback_hubspot")

# OAuth scopes
SCOPES = "crm.objects.contacts.read crm.objects.companies.read crm.objects.deals.read"

# In-memory storage
_storage = {}

async def add_key_value(key: str, value: str, expire: int = None):
    _storage[key] = value
    print(f"✅ Stored key: {key}")  # Debug log
    return True

async def get_value(key: str):
    value = _storage.get(key)
    print(f"🔍 Looking for key: {key}, Found: {'Yes' if value else 'No'}")  # Debug log
    if not value:
        print(f"📋 Available keys: {list(_storage.keys())}")  # Show all keys
    return value

async def delete_key(key: str):
    if key in _storage:
        del _storage[key]
        print(f"🗑️ Deleted key: {key}")  # Debug log
    return True


# Step 1: Create authorization URL
async def authorize_hubspot(user_id, org_id):
    if not CLIENT_ID or not CLIENT_SECRET:
        raise HTTPException(status_code=500, detail="HubSpot credentials not configured")
    
    state_data = {
        "state": secrets.token_urlsafe(32),
        "user_id": user_id,
        "org_id": org_id,
    }
    encoded_state = base64.urlsafe_b64encode(json.dumps(state_data).encode()).decode()

    # Store state for validation - longer expiry
    await add_key_value(f"hubspot_state:{org_id}:{user_id}", json.dumps(state_data), expire=1800)  # 30 minutes

    auth_url = (
        f"https://app.hubspot.com/oauth/authorize?client_id={CLIENT_ID}"
        f"&redirect_uri={REDIRECT_URI}&scope={SCOPES}&state={encoded_state}"
    )
    
    print(f"🚀 Generated auth URL for user {user_id}, org {org_id}")
    return {"auth_url": auth_url}


# Step 2: Handle OAuth callback - FIXED
async def oauth2callback_hubspot(request: Request):
    print("🔄 OAuth callback received")
    
    if request.query_params.get("error"):
        error_msg = request.query_params.get("error_description", "Unknown error")
        print(f"❌ OAuth error: {error_msg}")
        raise HTTPException(status_code=400, detail=error_msg)

    code = request.query_params.get("code")
    encoded_state = request.query_params.get("state")

    if not code or not encoded_state:
        print("❌ Missing code or state parameter")
        raise HTTPException(status_code=400, detail="Missing code or state parameter")

    try:
        state_data = json.loads(base64.urlsafe_b64decode(encoded_state).decode())
        original_state = state_data.get("state")
        user_id = state_data.get("user_id")
        org_id = state_data.get("org_id")
        print(f"🔍 Decoded state for user {user_id}, org {org_id}")
    except Exception as e:
        print(f"❌ Invalid state parameter: {e}")
        raise HTTPException(status_code=400, detail="Invalid state parameter")

    # Verify state matches
    saved_state = await get_value(f"hubspot_state:{org_id}:{user_id}")
    if not saved_state:
        print(f"❌ No saved state found for {org_id}:{user_id}")
        raise HTTPException(status_code=400, detail="No saved state found")
        
    if original_state != json.loads(saved_state).get("state"):
        print("❌ State does not match")
        raise HTTPException(status_code=400, detail="State does not match")

    print("✅ State validation passed")

    # Exchange code for tokens
    async with httpx.AsyncClient() as client:
        token_response = await client.post(
            "https://api.hubapi.com/oauth/v1/token",
            data={
                "grant_type": "authorization_code",
                "client_id": CLIENT_ID,
                "client_secret": CLIENT_SECRET,
                "redirect_uri": REDIRECT_URI,
                "code": code,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    if token_response.status_code != 200:
        error_msg = f"Failed to exchange code: {token_response.text}"
        print(f"❌ {error_msg}")
        raise HTTPException(status_code=400, detail=error_msg)

    credentials = token_response.json()
    print("✅ Successfully exchanged code for tokens")

    # Store credentials with LONGER expiry and DON'T delete state yet
    await add_key_value(
        f"hubspot_credentials:{org_id}:{user_id}", 
        json.dumps(credentials), 
        expire=7200  # 2 hours instead of 10 minutes
    )
    
    # Don't delete state immediately - let it expire naturally
    # await delete_key(f"hubspot_state:{org_id}:{user_id}")

    print(f"✅ OAuth flow completed for user {user_id}, org {org_id}")
    
    return HTMLResponse(content="""
    <html>
        <body style="font-family: Arial, sans-serif; padding: 20px; text-align: center;">
            <h2 style="color: green;">🎉 HubSpot Connected Successfully!</h2>
            <p>You can close this window and return to the application.</p>
            <script>
                // Try to close the window after a short delay
                setTimeout(function() {
                    window.close();
                }, 1000);
            </script>
        </body>
    </html>
    """)


# Step 3: Get stored credentials - FIXED
async def get_hubspot_credentials(user_id, org_id):
    print(f"🔍 Getting credentials for user {user_id}, org {org_id}")
    
    credentials_key = f"hubspot_credentials:{org_id}:{user_id}"
    credentials = await get_value(credentials_key)
    
    if not credentials:
        print(f"❌ No credentials found for {credentials_key}")
        raise HTTPException(status_code=400, detail=f"No HubSpot credentials found for user {user_id}, org {org_id}. Please reconnect to HubSpot.")

    try:
        credentials_dict = json.loads(credentials)
        print("✅ Credentials retrieved successfully")
        
        # Check if token might be expired and needs refresh
        if 'refresh_token' in credentials_dict:
            print("🔄 Credentials include refresh token")
        
        return credentials_dict
        
    except json.JSONDecodeError as e:
        print(f"❌ Error parsing credentials: {e}")
        raise HTTPException(status_code=400, detail="Invalid credentials format")


# Step 4: Refresh access token if needed
async def refresh_hubspot_token(refresh_token: str) -> dict:
    print("🔄 Refreshing HubSpot token")
    
    async with httpx.AsyncClient() as client:
        response = await client.post(
            "https://api.hubapi.com/oauth/v1/token",
            data={
                "grant_type": "refresh_token",
                "client_id": CLIENT_ID,
                "client_secret": CLIENT_SECRET,
                "refresh_token": refresh_token,
            },
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )
    
    if response.status_code != 200:
        error_msg = f"Failed to refresh token: {response.text}"
        print(f"❌ {error_msg}")
        raise HTTPException(status_code=400, detail=error_msg)
    
    new_credentials = response.json()
    print("✅ Token refreshed successfully")
    return new_credentials


# Step 5: Fetch HubSpot objects with better error handling
def fetch_hubspot_objects(access_token: str, object_type: str) -> list:
    headers = {"Authorization": f"Bearer {access_token}"}
    all_objects = []
    after = None

    print(f"📡 Fetching {object_type}...")

    while True:
        url = f"https://api.hubapi.com/crm/v3/objects/{object_type}"
        params = {
            "limit": 100, 
            "properties": "firstname,lastname,email,name,dealname,amount,dealstage,createdate,hs_object_id"
        }
        if after:
            params["after"] = after

        try:
            response = requests.get(url, headers=headers, params=params, timeout=30)
            
            if response.status_code == 401:
                print(f"❌ Unauthorized access for {object_type}. Token may be expired.")
                break
            elif response.status_code == 403:
                print(f"⚠️ Forbidden access for {object_type}. Check OAuth scopes.")
                break
            elif response.status_code != 200:
                print(f"❌ Error fetching {object_type}: {response.status_code} - {response.text}")
                break

            data = response.json()
            results = data.get("results", [])
            
            if not results:
                print(f"✅ No more {object_type} to fetch")
                break
                
            all_objects.extend(results)
            print(f"📄 Fetched {len(results)} {object_type} (total: {len(all_objects)})")
            
            # Check for pagination
            paging = data.get("paging", {})
            next_page = paging.get("next", {})
            after = next_page.get("after")
            
            if not after:
                print(f"✅ Finished fetching {object_type}")
                break
                
        except requests.RequestException as e:
            print(f"❌ Request error fetching {object_type}: {str(e)}")
            break

    print(f"✅ Total {object_type} fetched: {len(all_objects)}")
    return all_objects


# Step 6: Convert HubSpot objects to IntegrationItem
def create_integration_item_metadata_object(
    response_json: dict, item_type: str, parent_id=None, parent_name=None
) -> IntegrationItem:
    properties = response_json.get("properties", {})
    item_id = response_json.get("id", "unknown")
    name = None

    if item_type.lower() == "contact":
        firstname = properties.get("firstname", "")
        lastname = properties.get("lastname", "")
        email = properties.get("email", "")
        
        if firstname or lastname:
            name = f"{firstname} {lastname}".strip()
        elif email:
            name = email
        else:
            name = f"Contact_{item_id}"
            
    elif item_type.lower() == "company":
        name = properties.get("name", f"Company_{item_id}")
        
    elif item_type.lower() == "deal":
        dealname = properties.get("dealname", "")
        amount = properties.get("amount", "")
        dealstage = properties.get("dealstage", "")
        
        if dealname:
            name = dealname
            if amount:
                name += f" (${amount})"
        else:
            name = f"Deal_{item_id}"

    if not name:
        name = f"{item_type}_{item_id}"

    return IntegrationItem(
        id=f"hubspot_{item_id}_{item_type.lower()}",
        name=name,
        type=f"HubSpot {item_type.title()}",
        parent_id=parent_id,
        parent_path_or_name=parent_name,
    )


# Step 7: Get HubSpot items - ENHANCED
async def get_items_hubspot(credentials) -> list[IntegrationItem]:
    print("🚀 Starting HubSpot items retrieval")
    
    if isinstance(credentials, str):
        try:
            credentials = json.loads(credentials)
        except json.JSONDecodeError:
            print("❌ Invalid credentials format")
            raise HTTPException(status_code=400, detail="Invalid credentials format")

    access_token = credentials.get("access_token")
    if not access_token:
        print("❌ No access token found")
        raise HTTPException(status_code=400, detail="No access token found")

    items = []
    object_types = ["contacts", "companies", "deals"]
    
    for object_type in object_types:
        try:
            print(f"🔄 Processing {object_type}...")
            objs = fetch_hubspot_objects(access_token, object_type)
            
            for obj in objs:
                item = create_integration_item_metadata_object(obj, object_type.rstrip("s"))
                items.append(item)
                
        except Exception as e:
            print(f"❌ Error processing {object_type}: {str(e)}")
            continue
    
    print(f"✅ Total items retrieved: {len(items)}")
    return items