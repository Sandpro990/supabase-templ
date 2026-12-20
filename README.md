# Frontend use:

1. create a session:
 - create post request to https://[url].supabase.co/auth/v1/token?grant_type=password
 - add headers: Content-Type: application/json and apiKey: <publishable_key>
 - add raw JSON: {"email":"example@gmail.com","password":"{{supabase_password}}"}
 - copy access token

2. creating, deleting, modifying:
 -  inside of the authorization, set the auth type to bearer token and put in the access token
 -  set the body to 'form-data' and just add the required things
 -  URLs: - /api/announcements/create
          - /api/announcements/delete
          - /api/announcements/modify
